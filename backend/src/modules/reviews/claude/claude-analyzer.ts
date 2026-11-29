import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { createHash } from 'node:crypto';
import type { Logger } from '../../../lib/logger.ts';
import {
  AnalysisError,
  type AnalysisInput,
  type AnalysisMeta,
  type AnalysisResult,
  type ReviewAnalyzer,
} from '../review.types.ts';
import { PROMPT_VERSION, SYSTEM_PROMPT, buildUserMessage, reviewOutputSchema } from './review-prompt.ts';

export type ClaudeEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ClaudeAnalyzerOptions = {
  apiKey?: string;
  model: string;
  effort: ClaudeEffort;
  timeoutMs: number;
  maxRetries: number;
  logger: Logger;
  /** Injected in tests. */
  client?: Anthropic;
};

const MAX_OUTPUT_TOKENS = 16_000;
// Server-side refusal fallback: if the model declines (e.g. a security-heavy snippet trips a
// safety classifier), the API retries on a fallback model within the same call.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const OUTPUT_FORMAT = betaZodOutputFormat(reviewOutputSchema);

/** Fingerprint of everything that shapes the model's behaviour besides the snippet itself. */
export const PROMPT_HASH = createHash('sha256')
  .update(SYSTEM_PROMPT)
  .update(JSON.stringify(OUTPUT_FORMAT.schema))
  .digest('hex');

type Usage = {
  input_tokens: number;
  output_tokens: number;
  iterations?: Array<{ type: string }> | null;
};

/** Reviews code with Claude using structured outputs, so findings are schema-valid JSON. */
export class ClaudeReviewAnalyzer implements ReviewAnalyzer {
  readonly #client?: Anthropic;
  readonly #model: string;
  readonly #effort: ClaudeEffort;
  readonly #logger: Logger;

  constructor(options: ClaudeAnalyzerOptions) {
    this.#model = options.model;
    this.#effort = options.effort;
    this.#logger = options.logger.child({ module: 'claude' });
    // SDK retries 408/409/429/5xx and connection errors with exponential backoff.
    this.#client =
      options.client ??
      (options.apiKey
        ? new Anthropic({
            apiKey: options.apiKey,
            timeout: options.timeoutMs,
            maxRetries: options.maxRetries,
          })
        : undefined);
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult> {
    const base = {
      promptVersion: PROMPT_VERSION,
      promptHash: PROMPT_HASH,
      requestedModel: this.#model,
      effort: this.#effort,
    };
    if (!this.#client) {
      throw new AnalysisError(
        'not_configured',
        'AI review is not configured on the server (missing ANTHROPIC_API_KEY).',
        { meta: base },
      );
    }

    let response;
    try {
      // Note: although typed as an APIPromise, parse() resolves to a plain promise at runtime,
      // so withResponse() (and the request id) isn't available on success. The message id
      // identifies the call; API errors still carry the request id (see toAnalysisError).
      response = await this.#client.beta.messages.parse({
        model: this.#model,
        max_tokens: MAX_OUTPUT_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        output_config: { effort: this.#effort, format: OUTPUT_FORMAT },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildUserMessage(input) }],
      });
    } catch (err) {
      throw toAnalysisError(err, base);
    }

    const usage = response.usage as Usage;
    const meta: AnalysisMeta = {
      ...base,
      servedModel: response.model,
      stopReason: response.stop_reason ?? null,
      // A fallback model answered if usage.iterations has a fallback entry (or the model differs).
      fallbackUsed:
        (usage.iterations ?? []).some((entry) => entry.type === 'fallback_message') ||
        response.model !== this.#model,
      messageId: response.id,
      requestId: null, // only available on API errors (see note above)
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      rawOutput: response.parsed_output ? JSON.stringify(response.parsed_output) : null,
    };
    this.#logger.debug(
      {
        messageId: meta.messageId,
        requestId: meta.requestId,
        model: meta.servedModel,
        stopReason: meta.stopReason,
        fallbackUsed: meta.fallbackUsed,
        inputTokens: meta.inputTokens,
        outputTokens: meta.outputTokens,
      },
      'Claude response received',
    );

    if (response.stop_reason === 'refusal') {
      this.#logger.warn({ messageId: response.id, details: response.stop_details }, 'Claude refused');
      throw new AnalysisError('refused', 'The AI declined to review this snippet.', { meta });
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AnalysisError(
        'truncated',
        'The review was too long to complete. Try a shorter snippet.',
        { meta },
      );
    }
    const output = response.parsed_output;
    if (!output) {
      throw new AnalysisError('invalid_output', 'The AI returned an invalid review. Please retry.', {
        meta,
      });
    }

    return {
      model: response.model,
      meta,
      staticVerdicts: output.static_verdicts.map((v) => ({ id: v.id, verdict: v.verdict, reason: v.reason })),
      findings: output.findings.map((f) => ({
        lineStart: f.line_start,
        lineEnd: f.line_end,
        severity: f.severity,
        category: f.category,
        description: f.description,
        suggestedFix: f.suggested_fix,
      })),
    };
  }
}

/** Maps SDK errors (after its own retries) to user-safe messages. Most specific first. */
export function toAnalysisError(err: unknown, meta?: Partial<AnalysisMeta>): AnalysisError {
  const options = { cause: err, meta };
  if (err instanceof AnalysisError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AnalysisError('auth', 'The AI provider rejected the server credentials.', options);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new AnalysisError('rate_limited', 'The AI service is busy. Please retry shortly.', options);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AnalysisError('timeout', 'The AI service took too long to respond. Please retry.', options);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AnalysisError('unavailable', 'Could not reach the AI service. Please retry.', options);
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new AnalysisError('rejected', 'The AI service rejected the review request.', options);
  }
  if (err instanceof Anthropic.APIError) {
    const requestId = err.requestID ?? null;
    return new AnalysisError('unavailable', 'The AI service failed. Please retry.', {
      ...options,
      meta: { ...meta, requestId },
    });
  }
  // Non-API errors here come from parsing the model output.
  return new AnalysisError('invalid_output', 'The AI returned an invalid review. Please retry.', options);
}
