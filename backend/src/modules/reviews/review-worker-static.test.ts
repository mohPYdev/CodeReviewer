import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  FakeAnalyzer,
  FakeStaticAnalyzer,
  createSnippet,
  createTestContext,
  createTestWorker,
  parseLogs,
  registerUser,
} from '../../test/helpers.ts';
import { AnalysisError } from './review.types.ts';
import type { StaticResult } from './static/static-analysis.types.ts';

const STATIC_META = {
  tool: 'semgrep' as const,
  version: '1.187.0',
  rulesetVersion: 'f'.repeat(64),
  durationMs: 1200,
  rawOutput: '[]',
};

const result = (id: string, line: number, overrides: Partial<StaticResult> = {}): StaticResult => ({
  id,
  ruleId: `python.rule.${id}`,
  lineStart: line,
  lineEnd: line,
  severity: 'warning',
  category: 'security',
  message: `Static ${id}`,
  cwe: ['CWE-89'],
  suggestedFix: null,
  ...overrides,
});

async function setup(staticResults: StaticResult[]) {
  const ctx = createTestContext();
  const alice = await registerUser(ctx.app);
  const analyzer = new FakeAnalyzer();
  const staticAnalyzer = new FakeStaticAnalyzer();
  staticAnalyzer.handler = async () => ({ status: 'ok', results: staticResults, meta: STATIC_META });
  const worker = createTestWorker(ctx, analyzer, { staticAnalyzer });
  const snippet = await createSnippet(ctx.app, alice.cookie, { code: 'a\nb\nc\nd\ne' });
  const getReview = async () =>
    (await request(ctx.app).get(`/api/reviews/${snippet.latestReview.id}`).set('Cookie', alice.cookie).expect(200))
      .body;
  return { ...ctx, alice, analyzer, staticAnalyzer, worker, snippet, getReview };
}

describe('ReviewWorker with static analysis', () => {
  it('gives Claude the static results and merges its verdicts with its own findings', async () => {
    const ctx = await setup([result('S1', 2), result('S2', 4)]);
    ctx.analyzer.handler = async () => ({
      model: 'claude-test',
      staticVerdicts: [
        { id: 'S1', verdict: 'confirmed', reason: 'User input reaches the query.' },
        { id: 'S2', verdict: 'false_positive', reason: 'The value is a constant.' },
      ],
      findings: [
        { lineStart: 5, lineEnd: 5, severity: 'info', category: 'style', description: 'Rename x', suggestedFix: null },
      ],
    });
    await ctx.worker.drain();

    assert.deepEqual(ctx.staticAnalyzer.calls, [{ language: 'python', code: 'a\nb\nc\nd\ne' }]);
    assert.deepEqual(ctx.analyzer.calls[0].staticAnalysis, {
      available: true,
      results: [result('S1', 2), result('S2', 4)],
    });

    const { review, findings } = await ctx.getReview();
    assert.equal(review.status, 'completed');
    assert.deepEqual(
      findings.map((f: Record<string, unknown>) => [f.lineStart, f.source, f.ruleId, f.aiVerdict, f.resolution]),
      [
        [2, 'semgrep', 'python.rule.S1', 'confirmed', 'open'],
        [4, 'semgrep', 'python.rule.S2', 'false_positive', 'dismissed'],
        [5, 'claude', null, null, 'open'],
      ],
    );
    assert.equal(findings[1].resolvedBy, null, 'ruled out by Claude, not by a person');
    assert.equal(findings[0].aiVerdictReason, 'User input reaches the query.');
    assert.deepEqual(review.run.staticAnalysis, {
      status: 'ok',
      tool: 'semgrep',
      version: '1.187.0',
      rulesetVersion: 'f'.repeat(64),
      durationMs: 1200,
      resultCount: 2,
    });
    assert.equal(review.run.aiError, null);
  });

  it('counts ruled-out findings as handled for the snippet state', async () => {
    const ctx = await setup([result('S1', 2)]);
    ctx.analyzer.handler = async () => ({
      model: 'm',
      staticVerdicts: [{ id: 'S1', verdict: 'false_positive', reason: 'Constant.' }],
      findings: [],
    });
    await ctx.worker.drain();
    const snippet = await request(ctx.app).get(`/api/snippets/${ctx.snippet.id}`).set('Cookie', ctx.alice.cookie);
    assert.equal(snippet.body.snippet.state, 'closed');
  });

  it('completes with static results only when Claude fails, and says why', async () => {
    const ctx = await setup([result('S1', 2)]);
    ctx.analyzer.handler = async () => {
      throw new AnalysisError('rate_limited', 'The AI service is busy. Please retry shortly.');
    };
    await ctx.worker.drain();

    const { review, findings } = await ctx.getReview();
    assert.equal(review.status, 'completed');
    assert.equal(review.run.aiError, 'The AI service is busy. Please retry shortly.');
    assert.equal(review.run.errorKind, 'rate_limited');
    assert.deepEqual(
      findings.map((f: Record<string, unknown>) => [f.source, f.aiVerdict, f.resolution]),
      [['semgrep', null, 'open']],
    );
    assert.ok(parseLogs(ctx.logs).some((l) => l.msg === 'AI review failed; completing with static analysis only'));
  });

  it('still fails the review when neither stage produced anything', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const analyzer = new FakeAnalyzer();
    analyzer.handler = async () => {
      throw new AnalysisError('unavailable', 'Could not reach the AI service. Please retry.');
    };
    const staticAnalyzer = new FakeStaticAnalyzer();
    staticAnalyzer.handler = async () => ({ status: 'failed', error: 'boom', meta: STATIC_META });
    const snippet = await createSnippet(ctx.app, alice.cookie);
    await createTestWorker(ctx, analyzer, { staticAnalyzer }).drain();

    const row = ctx.db
      .prepare('SELECT status, static_status FROM reviews WHERE id = ?')
      .get(snippet.latestReview.id) as Record<string, unknown>;
    assert.deepEqual(row, { status: 'failed', static_status: 'failed' });
  });

  it('runs the AI review normally when static analysis fails', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const analyzer = new FakeAnalyzer();
    const staticAnalyzer = new FakeStaticAnalyzer();
    staticAnalyzer.handler = async () => {
      throw new Error('crashed');
    };
    const snippet = await createSnippet(ctx.app, alice.cookie);
    await createTestWorker(ctx, analyzer, { staticAnalyzer }).drain();

    assert.equal(analyzer.calls[0].staticAnalysis?.available, false);
    const status = ctx.db.prepare('SELECT status FROM reviews WHERE id = ?').pluck().get(snippet.latestReview.id);
    assert.equal(status, 'completed');
  });

  it("keeps static results Claude didn't judge, and drops Claude's duplicates", async () => {
    const ctx = await setup([result('S1', 2), result('S2', 4)]);
    ctx.analyzer.handler = async () => ({
      model: 'm',
      staticVerdicts: [{ id: 'S1', verdict: 'confirmed', reason: 'Real.' }],
      findings: [
        { lineStart: 2, lineEnd: 2, severity: 'critical', category: 'security', description: 'Same SQLi', suggestedFix: null },
      ],
    });
    await ctx.worker.drain();

    const { findings } = await ctx.getReview();
    assert.deepEqual(
      findings.map((f: Record<string, unknown>) => [f.lineStart, f.source, f.aiVerdict]),
      [
        [2, 'semgrep', 'confirmed'],
        [4, 'semgrep', null],
      ],
    );
    const completed = parseLogs(ctx.logs).find((l) => l.msg === 'Review completed');
    assert.equal(completed?.duplicatesDropped, 1);
    assert.ok(parseLogs(ctx.logs).some((l) => l.msg?.toString().includes('no verdict')));
  });
});
