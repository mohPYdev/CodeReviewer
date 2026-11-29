import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  FakeAnalyzer,
  createReviewedSnippet,
  createSnippet,
  createTestContext,
  createTestWorker,
  registerUser,
} from '../../test/helpers.ts';
import { AnalysisError, type FindingDraft } from '../reviews/review.types.ts';

const draft = (lineStart: number): FindingDraft => ({
  lineStart,
  lineEnd: lineStart,
  severity: 'warning',
  category: 'bug',
  description: `Issue on line ${lineStart}`,
  suggestedFix: null,
});

async function setup() {
  const ctx = createTestContext();
  const alice = await registerUser(ctx.app);
  const get = async (id: number) =>
    (await request(ctx.app).get(`/api/snippets/${id}`).set('Cookie', alice.cookie).expect(200)).body.snippet;
  const resolve = (findingId: number, resolution: string) =>
    request(ctx.app)
      .patch(`/api/findings/${findingId}`)
      .set('Cookie', alice.cookie)
      .send({ resolution })
      .expect(200);
  return { ...ctx, alice, get, resolve };
}

describe('snippet open/closed state', () => {
  it('is open while the review is queued', async () => {
    const { app, alice, get } = await setup();
    const snippet = await createSnippet(app, alice.cookie);
    assert.equal((await get(snippet.id)).state, 'open');
  });

  it('is open when the review failed', async () => {
    const ctx = await setup();
    const snippet = await createSnippet(ctx.app, ctx.alice.cookie);
    const analyzer = new FakeAnalyzer();
    analyzer.handler = async () => {
      throw new AnalysisError('unavailable', 'down');
    };
    await createTestWorker(ctx, analyzer).drain();
    assert.equal((await ctx.get(snippet.id)).state, 'open');
  });

  it('stays open until every finding is accepted or dismissed, then closes', async () => {
    const ctx = await setup();
    const { snippet, findings } = await createReviewedSnippet(ctx, ctx.alice.cookie, [draft(1), draft(2)]);
    assert.deepEqual(
      { state: (await ctx.get(snippet.id)).state, open: (await ctx.get(snippet.id)).openFindingCount },
      { state: 'open', open: 2 },
    );

    await ctx.resolve(findings[0].id, 'accepted');
    assert.equal((await ctx.get(snippet.id)).state, 'open');
    assert.equal((await ctx.get(snippet.id)).openFindingCount, 1);

    await ctx.resolve(findings[1].id, 'dismissed');
    const closed = await ctx.get(snippet.id);
    assert.equal(closed.state, 'closed');
    assert.equal(closed.openFindingCount, 0);

    await ctx.resolve(findings[1].id, 'open'); // reopening a finding reopens the snippet
    assert.equal((await ctx.get(snippet.id)).state, 'open');
  });

  it('is closed when the review found nothing to handle', async () => {
    const ctx = await setup();
    const { snippet } = await createReviewedSnippet(ctx, ctx.alice.cookie, []);
    assert.equal((await ctx.get(snippet.id)).state, 'closed');
  });

  it('reopens when a new review is requested, and follows the new review', async () => {
    const ctx = await setup();
    const { snippet, findings } = await createReviewedSnippet(ctx, ctx.alice.cookie, [draft(1)]);
    await ctx.resolve(findings[0].id, 'accepted');
    assert.equal((await ctx.get(snippet.id)).state, 'closed');

    await request(ctx.app).post(`/api/snippets/${snippet.id}/reviews`).set('Cookie', ctx.alice.cookie).expect(202);
    assert.equal((await ctx.get(snippet.id)).state, 'open');

    // The new review's findings decide the state, not the old (resolved) ones.
    const analyzer = new FakeAnalyzer();
    analyzer.handler = async () => ({ model: 'm', findings: [draft(2)] });
    await createTestWorker(ctx, analyzer).drain();
    const rerun = await ctx.get(snippet.id);
    assert.equal(rerun.state, 'open');
    assert.equal(rerun.openFindingCount, 1);
  });

  it('filters the list by state', async () => {
    const ctx = await setup();
    const handled = await createReviewedSnippet(ctx, ctx.alice.cookie, [draft(1)]);
    await ctx.resolve(handled.findings[0].id, 'dismissed');
    await createReviewedSnippet(ctx, ctx.alice.cookie, [draft(1)]); // still has an open finding
    await createSnippet(ctx.app, ctx.alice.cookie); // queued

    const list = async (query: string) =>
      (await request(ctx.app).get(`/api/snippets?${query}`).set('Cookie', ctx.alice.cookie).expect(200)).body;

    const closed = await list('state=closed');
    assert.deepEqual(closed.snippets.map((s: { id: number }) => s.id), [handled.snippet.id]);
    assert.equal(closed.total, 1);
    assert.equal((await list('state=open')).total, 2);
    assert.equal((await list('state=open&status=reviewed')).total, 1);
  });
});
