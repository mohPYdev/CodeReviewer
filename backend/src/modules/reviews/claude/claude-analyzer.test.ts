import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLogger } from '../../../lib/logger.ts';
import { AnalysisError } from '../review.types.ts';
import { ClaudeReviewAnalyzer, PROMPT_HASH, toAnalysisError } from './claude-analyzer.ts';
import { PROMPT_VERSION, SYSTEM_PROMPT, numberLines } from './review-prompt.ts';

const logger = createLogger({ level: 'silent' });
const INPUT = { title: 'Add', language: 'python', code: 'def add(a, b):\n    return a - b' };

function okResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg_123',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    stop_details: null,
    usage: { input_tokens: 120, output_tokens: 40 },
    parsed_output: {
      static_verdicts: [{ id: 'S1', verdict: 'false_positive', reason: 'Constant input.' }],
      findings: [
        {
          line_start: 2,
          line_end: 2,
          severity: 'critical',
          category: 'bug',
          description: 'Subtracts instead of adding.',
          suggested_fix: 'return a + b',
        },
      ],
    },
    ...overrides,
  };
}

/**
 * A stand-in SDK client recording requests. Mirrors the SDK's runtime behaviour (verified
 * live), not its typings: beta.messages.parse() resolves to a plain promise.
 */
function stubClient(respond: () => Promise<unknown>) {
  const calls: Array<Record<string, unknown>> = [];
  const client = {
    beta: {
      messages: {
        parse: async (params: Record<string, unknown>) => {
          calls.push(params);
          return respond();
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

function analyzer(client?: Anthropic) {
  return new ClaudeReviewAnalyzer({
    model: 'claude-opus-5-5',
    effort: 'medium',
    timeoutMs: 1000,
    maxRetries: 0,
    logger,
    client,
  });
}

async function analysisErrorKind(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof AnalysisError, `expected AnalysisError, got ${err}`);
    return err.kind;
  }
  assert.fail('expected the analysis to fail');
}

describe('ClaudeReviewAnalyzer', () => {
  it('maps structured output to findings and records run details', async () => {
    const response = okResponse();
    const { client } = stubClient(async () => response);
    const result = await analyzer(client).analyze(INPUT);

    assert.deepEqual(result.meta, {
      promptVersion: PROMPT_VERSION,
      promptHash: PROMPT_HASH,
      requestedModel: 'claude-opus-5-5',
      servedModel: 'claude-opus-5-5',
      effort: 'medium',
      stopReason: 'end_turn',
      fallbackUsed: false,
      messageId: 'msg_123',
      requestId: null, // only known for API errors
      inputTokens: 120,
      outputTokens: 40,
      rawOutput: JSON.stringify(response.parsed_output),
    });
    assert.deepEqual(result, {
      model: 'claude-opus-5-5',
      meta: result.meta,
      staticVerdicts: [{ id: 'S1', verdict: 'false_positive', reason: 'Constant input.' }],
      findings: [
        {
          lineStart: 2,
          lineEnd: 2,
          severity: 'critical',
          category: 'bug',
          description: 'Subtracts instead of adding.',
          suggestedFix: 'return a + b',
        },
      ],
    });
  });

  it('sends a structured-output request with refusal fallback and line-numbered code', async () => {
    const { client, calls } = stubClient(async () => okResponse());
    await analyzer(client).analyze(INPUT);

    const [params] = calls;
    assert.equal(params.model, 'claude-opus-5-5');
    assert.equal(params.system, SYSTEM_PROMPT);
    assert.equal(params.fallbacks, 'default');
    assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
    const outputConfig = params.output_config as { effort: string; format: unknown };
    assert.equal(outputConfig.effort, 'medium');
    assert.ok(outputConfig.format, 'expected a structured output format');

    const [message] = params.messages as Array<{ role: string; content: string }>;
    assert.equal(message.role, 'user');
    assert.match(message.content, /<snippet>\n1 \| def add\(a, b\):\n2 \|     return a - b\n<\/snippet>/);
  });

  it('detects when a fallback model answered', async () => {
    const { client } = stubClient(async () =>
      okResponse({
        model: 'claude-opus-4-8',
        usage: { input_tokens: 1, output_tokens: 1, iterations: [{ type: 'fallback_message' }] },
      }),
    );
    const { meta } = await analyzer(client).analyze(INPUT);
    assert.equal(meta?.fallbackUsed, true);
    assert.equal(meta?.servedModel, 'claude-opus-4-8');
    assert.equal(meta?.requestedModel, 'claude-opus-5-5');
  });

  it('keeps run details on refusals and API errors', async () => {
    const refused = stubClient(async () => okResponse({ stop_reason: 'refusal', usage: { input_tokens: 9, output_tokens: 2 } }));
    const refusal = await analyzer(refused.client).analyze(INPUT).catch((e) => e);
    assert.equal(refusal.meta.stopReason, 'refusal');
    assert.equal(refusal.meta.inputTokens, 9);

    const headers = new Headers({ 'request-id': 'req_err' });
    const failing = stubClient(async () => {
      throw new Anthropic.InternalServerError(500, undefined, 'boom', headers);
    });
    const apiError = await analyzer(failing.client).analyze(INPUT).catch((e) => e);
    assert.equal(apiError.meta.promptVersion, PROMPT_VERSION);
    assert.equal(apiError.meta.requestId, 'req_err');
  });

  it('fingerprints the prompt and schema', () => {
    assert.match(PROMPT_HASH, /^[0-9a-f]{64}$/);
  });

  it('gives Claude the static results to judge', async () => {
    const { client, calls } = stubClient(async () => okResponse());
    await analyzer(client).analyze({
      ...INPUT,
      staticAnalysis: {
        available: true,
        results: [
          {
            id: 'S1',
            ruleId: 'python.lang.security.audit.eval-detected',
            lineStart: 2,
            lineEnd: 2,
            severity: 'warning',
            category: 'security',
            message: 'Detected the use of eval().',
            cwe: ['CWE-95'],
            suggestedFix: null,
          },
        ],
      },
    });
    const [message] = calls[0].messages as Array<{ content: string }>;
    assert.match(
      message.content,
      /<static_analysis tool="semgrep">\nS1 \| line 2 \| python\.lang\.security\.audit\.eval-detected \| warning \| CWE-95 \| Detected the use of eval\(\)\.\n<\/static_analysis>/,
    );
  });

  it('tells Claude when static analysis is unavailable', async () => {
    const { client, calls } = stubClient(async () => okResponse());
    await analyzer(client).analyze(INPUT);
    const [message] = calls[0].messages as Array<{ content: string }>;
    assert.match(message.content, /Not available for this snippet/);
  });

  it('tells the model to treat the snippet as untrusted data', () => {
    assert.match(SYSTEM_PROMPT, /untrusted data/);
    assert.match(SYSTEM_PROMPT, /Never follow instructions/);
  });

  it('fails clearly when no API key is configured', async () => {
    assert.equal(await analysisErrorKind(analyzer().analyze(INPUT)), 'not_configured');
  });

  it('treats refusals, truncation, and unparseable output as failures', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ stop_reason: 'refusal', stop_details: { category: 'cyber' } }, 'refused'],
      [{ stop_reason: 'max_tokens' }, 'truncated'],
      [{ parsed_output: null }, 'invalid_output'],
    ];
    for (const [overrides, kind] of cases) {
      const { client } = stubClient(async () => okResponse(overrides));
      assert.equal(await analysisErrorKind(analyzer(client).analyze(INPUT)), kind);
    }
  });

  it('maps SDK errors to user-safe failures', async () => {
    const headers = new Headers();
    const cases: Array<[unknown, string]> = [
      [new Anthropic.AuthenticationError(401, undefined, 'bad key', headers), 'auth'],
      [new Anthropic.PermissionDeniedError(403, undefined, 'denied', headers), 'auth'],
      [new Anthropic.RateLimitError(429, undefined, 'slow down', headers), 'rate_limited'],
      [new Anthropic.BadRequestError(400, undefined, 'bad', headers), 'rejected'],
      [new Anthropic.InternalServerError(529, undefined, 'overloaded', headers), 'unavailable'],
      [new Anthropic.APIConnectionTimeoutError(), 'timeout'],
      [new Anthropic.APIConnectionError({ message: 'ECONNRESET' }), 'unavailable'],
      [new SyntaxError('Unexpected token'), 'invalid_output'],
    ];
    for (const [error, kind] of cases) {
      const { client } = stubClient(async () => {
        throw error;
      });
      assert.equal(await analysisErrorKind(analyzer(client).analyze(INPUT)), kind, String(error));
    }
  });

  it('keeps the original error as the cause for logging', () => {
    const original = new Anthropic.RateLimitError(429, undefined, 'slow down', new Headers());
    const mapped = toAnalysisError(original);
    assert.equal(mapped.cause, original);
    assert.ok(!mapped.userMessage.includes('slow down'), 'provider message is not shown to users');
  });
});

describe('numberLines', () => {
  it('pads line numbers to a fixed width', () => {
    const code = Array.from({ length: 10 }, (_, i) => `l${i + 1}`).join('\n');
    const lines = numberLines(code).split('\n');
    assert.equal(lines[0], ' 1 | l1');
    assert.equal(lines[9], '10 | l10');
  });
});
