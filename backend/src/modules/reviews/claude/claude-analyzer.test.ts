import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLogger } from '../../../lib/logger.ts';
import { AnalysisError } from '../review.types.ts';
import { ClaudeReviewAnalyzer, toAnalysisError } from './claude-analyzer.ts';
import { SYSTEM_PROMPT, numberLines } from './review-prompt.ts';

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

/** A stand-in SDK client recording requests. */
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
  it('maps structured output to findings with model and usage', async () => {
    const { client } = stubClient(async () => okResponse());
    const result = await analyzer(client).analyze(INPUT);
    assert.deepEqual(result, {
      model: 'claude-opus-5-5',
      usage: { inputTokens: 120, outputTokens: 40 },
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
