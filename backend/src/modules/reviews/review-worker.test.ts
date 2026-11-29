import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  FakeAnalyzer,
  createSnippet,
  createTestContext,
  createTestWorker,
  parseLogs,
  registerUser,
} from '../../test/helpers.ts';
import { AnalysisError, type FindingDraft } from './review.types.ts';
import type { ReviewWorker } from './review-worker.ts';

const finding = (overrides: Partial<FindingDraft> = {}): FindingDraft => ({
  lineStart: 2,
  lineEnd: 2,
  severity: 'warning',
  category: 'bug',
  description: 'Possible bug',
  suggestedFix: null,
  ...overrides,
});

async function setup() {
  const ctx = createTestContext();
  const alice = await registerUser(ctx.app);
  const analyzer = new FakeAnalyzer();
  return { ...ctx, alice, analyzer, worker: createTestWorker(ctx, analyzer) };
}

function reviewRow(db: ReturnType<typeof createTestContext>['db'], snippetId: number) {
  return db
    .prepare('SELECT status, error, model FROM reviews WHERE snippet_id = ? ORDER BY id DESC')
    .get(snippetId) as { status: string; error: string | null; model: string | null };
}

function snippetStatus(db: ReturnType<typeof createTestContext>['db'], snippetId: number) {
  return db.prepare('SELECT review_status FROM snippets WHERE id = ?').pluck().get(snippetId);
}

describe('ReviewWorker', () => {
  it('reviews a queued snippet and stores its findings', async () => {
    const { app, db, alice, analyzer, worker } = await setup();
    analyzer.handler = async () => ({
      model: 'claude-test',
      findings: [finding({ lineStart: 3, lineEnd: 3 }), finding({ lineStart: 1, severity: 'critical' })],
    });
    const snippet = await createSnippet(app, alice.cookie, { title: 'T', code: 'a\nb\nc' });

    await worker.drain();

    assert.deepEqual(analyzer.calls, [{ title: 'T', language: 'python', code: 'a\nb\nc' }]);
    assert.deepEqual(reviewRow(db, snippet.id), { status: 'completed', error: null, model: 'claude-test' });
    assert.equal(snippetStatus(db, snippet.id), 'reviewed');

    const res = await request(app)
      .get(`/api/reviews/${snippet.latestReview.id}`)
      .set('Cookie', alice.cookie)
      .expect(200);
    assert.equal(res.body.review.status, 'completed');
    assert.deepEqual(
      res.body.findings.map((f: { lineStart: number; resolution: string }) => [f.lineStart, f.resolution]),
      [
        [1, 'open'],
        [3, 'open'],
      ],
      'findings are ordered by line and start open',
    );
  });

  it('completes with no findings when the code is clean', async () => {
    const { app, db, alice, worker } = await setup();
    const snippet = await createSnippet(app, alice.cookie);
    await worker.drain();
    assert.equal(reviewRow(db, snippet.id).status, 'completed');
    assert.equal(db.prepare('SELECT COUNT(*) FROM findings').pluck().get(), 0);
  });

  it('drops findings with invalid line references and logs it', async () => {
    const { app, db, alice, analyzer, worker, logs } = await setup();
    analyzer.handler = async () => ({
      model: 'm',
      findings: [finding({ lineStart: 2 }), finding({ lineStart: 42, lineEnd: 42 })],
    });
    await createSnippet(app, alice.cookie, { code: 'a\nb\nc' });

    await worker.drain();

    assert.equal(db.prepare('SELECT COUNT(*) FROM findings').pluck().get(), 1);
    const warning = parseLogs(logs).find((l) => l.msg === 'Dropped findings with invalid line references');
    assert.equal(warning?.dropped, 1);
  });

  it('marks the review failed with a user-safe message when analysis fails', async () => {
    const { app, db, alice, analyzer, worker, logs } = await setup();
    analyzer.handler = async () => {
      throw new AnalysisError('rate_limited', 'The AI service is busy. Please retry shortly.');
    };
    const snippet = await createSnippet(app, alice.cookie);

    await worker.drain();

    assert.deepEqual(reviewRow(db, snippet.id), {
      status: 'failed',
      error: 'The AI service is busy. Please retry shortly.',
      model: null,
    });
    assert.equal(snippetStatus(db, snippet.id), 'failed');
    const entry = parseLogs(logs).find((l) => l.msg === 'Review failed');
    assert.equal(entry?.kind, 'rate_limited');
    assert.equal(entry?.reviewId, snippet.latestReview.id);
  });

  it('never exposes unexpected internal errors to users', async () => {
    const { app, db, alice, analyzer, worker } = await setup();
    analyzer.handler = async () => {
      throw new Error('SQLITE_IOERR at /var/secret/path');
    };
    const snippet = await createSnippet(app, alice.cookie);

    await worker.drain();

    assert.equal(reviewRow(db, snippet.id).error, 'Unexpected error while reviewing. Please retry.');
  });

  it('processes reviews in FIFO order within the concurrency limit', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const analyzer = new FakeAnalyzer();
    const worker = createTestWorker(ctx, analyzer, { concurrency: 2 });
    let active = 0;
    let maxActive = 0;
    analyzer.handler = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return { model: 'm', findings: [] };
    };
    for (const title of ['first', 'second', 'third', 'fourth', 'fifth']) {
      await createSnippet(ctx.app, alice.cookie, { title });
    }

    await worker.drain();

    assert.deepEqual(
      analyzer.calls.map((c) => c.title),
      ['first', 'second', 'third', 'fourth', 'fifth'],
    );
    assert.equal(maxActive, 2);
    assert.equal(
      ctx.db.prepare("SELECT COUNT(*) FROM reviews WHERE status = 'completed'").pluck().get(),
      5,
    );
  });

  it('requeues reviews orphaned by a crash and then processes them', async () => {
    const { app, db, alice, worker } = await setup();
    const snippet = await createSnippet(app, alice.cookie);
    // Simulate a crash mid-review.
    db.prepare("UPDATE reviews SET status = 'in_progress', started_at = 'x'").run();
    db.prepare("UPDATE snippets SET review_status = 'in_progress'").run();

    assert.equal(worker.recoverOrphaned(), 1);
    assert.equal(snippetStatus(db, snippet.id), 'queued');
    await worker.drain();
    assert.equal(reviewRow(db, snippet.id).status, 'completed');
  });

  it('is woken by notify() instead of waiting for the next poll', async () => {
    let worker: ReviewWorker | undefined;
    const ctx = createTestContext({}, { onReviewQueued: () => worker?.notify() });
    const analyzer = new FakeAnalyzer();
    worker = createTestWorker(ctx, analyzer, { pollIntervalMs: 60_000 });
    const alice = await registerUser(ctx.app);
    worker.start();
    try {
      const snippet = await createSnippet(ctx.app, alice.cookie);
      const deadline = Date.now() + 2000;
      while (reviewRow(ctx.db, snippet.id).status !== 'completed' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(reviewRow(ctx.db, snippet.id).status, 'completed');
    } finally {
      await worker.stop();
    }
  });

  it("doesn't attribute review logs to the request that woke the worker", async () => {
    let worker: ReviewWorker | undefined;
    const ctx = createTestContext({}, { onReviewQueued: () => worker?.notify() });
    worker = createTestWorker(ctx, new FakeAnalyzer(), { pollIntervalMs: 60_000 });
    const alice = await registerUser(ctx.app);
    worker.start();
    try {
      const snippet = await createSnippet(ctx.app, alice.cookie);
      const deadline = Date.now() + 2000;
      while (reviewRow(ctx.db, snippet.id).status !== 'completed' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const completed = parseLogs(ctx.logs).find((l) => l.msg === 'Review completed');
      assert.equal(completed?.reviewId, snippet.latestReview.id);
      assert.equal(completed?.reqId, undefined);
      assert.equal(completed?.userId, undefined);
    } finally {
      await worker.stop();
    }
  });

  it('waits for in-flight reviews when stopping', async () => {
    const { app, db, alice, analyzer, worker } = await setup();
    let release: () => void = () => {};
    analyzer.handler = () =>
      new Promise((resolve) => {
        release = () => resolve({ model: 'm', findings: [] });
      });
    const snippet = await createSnippet(app, alice.cookie);
    worker.start();
    while (analyzer.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));

    const stopped = worker.stop();
    release();
    await stopped;
    assert.equal(reviewRow(db, snippet.id).status, 'completed');
  });
});
