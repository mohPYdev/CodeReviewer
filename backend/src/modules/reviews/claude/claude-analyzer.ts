import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { Logger } from '../../../lib/logger.ts';
import {
  AnalysisError,
  type AnalysisInput,
  type AnalysisResult,
  type ReviewAnalyzer,
} from '../review.types.ts';
import { SYSTEM_PROMPT, buildUserMessage, reviewOutputSchema } from './review-prompt.ts';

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
    if (!this.#client) {
      throw new AnalysisError(
        'not_configured',
        'AI review is not configured on the server (missing ANTHROPIC_API_KEY).',
      );
    }

    let response;
    try {
      response = await this.#client.beta.messages.parse({
        model: this.#model,
        max_tokens: MAX_OUTPUT_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        output_config: { effort: this.#effort, format: betaZodOutputFormat(reviewOutputSchema) },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildUserMessage(input) }],
      });
    } catch (err) {
      throw toAnalysisError(err);
    }

    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
    this.#logger.debug(
      { messageId: response.id, model: response.model, stopReason: response.stop_reason, usage },
      'Claude response received',
    );

    if (response.stop_reason === 'refusal') {
      this.#logger.warn({ messageId: response.id, details: response.stop_details }, 'Claude refused');
      throw new AnalysisError('refused', 'The AI declined to review this snippet.');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AnalysisError(
        'truncated',
        'The review was too long to complete. Try a shorter snippet.',
      );
    }
    const output = response.parsed_output;
    if (!output) {
      throw new AnalysisError('invalid_output', 'The AI returned an invalid review. Please retry.');
    }

    return {
      model: response.model,
      usage,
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
export function toAnalysisError(err: unknown): AnalysisError {
  const cause = { cause: err };
  if (err instanceof AnalysisError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AnalysisError('auth', 'The AI provider rejected the server credentials.', cause);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new AnalysisError('rate_limited', 'The AI service is busy. Please retry shortly.', cause);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AnalysisError('timeout', 'The AI service took too long to respond. Please retry.', cause);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AnalysisError('unavailable', 'Could not reach the AI service. Please retry.', cause);
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new AnalysisError('rejected', 'The AI service rejected the review request.', cause);
  }
  if (err instanceof Anthropic.APIError) {
    return new AnalysisError('unavailable', 'The AI service failed. Please retry.', cause);
  }
  // Non-API errors here come from parsing the model output.
  return new AnalysisError('invalid_output', 'The AI returned an invalid review. Please retry.', cause);
}
