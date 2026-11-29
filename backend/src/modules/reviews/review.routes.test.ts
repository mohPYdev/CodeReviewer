import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  FakeAnalyzer,
  createSnippet,
  createTestContext,
  createTestWorker,
  registerUser,
} from '../../test/helpers.ts';

describe('GET /api/reviews/:id', () => {
  it('requires authentication', async () => {
    const { app } = createTestContext();
    await request(app).get('/api/reviews/1').expect(401);
  });

  it('returns the review with its findings to any authenticated user', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const bob = await registerUser(ctx.app);
    const snippet = await createSnippet(ctx.app, alice.cookie);

    const queued = await request(ctx.app)
      .get(`/api/reviews/${snippet.latestReview.id}`)
      .set('Cookie', bob.cookie)
      .expect(200);
    assert.equal(queued.body.review.status, 'queued');
    assert.deepEqual(queued.body.findings, []);
  });

  it('returns 404 for unknown reviews and 400 for malformed ids', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    await request(app).get('/api/reviews/999').set('Cookie', cookie).expect(404);
    await request(app).get('/api/reviews/abc').set('Cookie', cookie).expect(400);
  });
});

describe('POST /api/snippets/:id/reviews', () => {
  async function setupReviewed() {
    const queued: number[] = [];
    const ctx = createTestContext({}, { onReviewQueued: (id) => queued.push(id) });
    const alice = await registerUser(ctx.app);
    const bob = await registerUser(ctx.app);
    const snippet = await createSnippet(ctx.app, alice.cookie);
    const analyzer = new FakeAnalyzer();
    analyzer.handler = async () => ({
      model: 'm',
      findings: [
        {
          lineStart: 1,
          lineEnd: 1,
          severity: 'info',
          category: 'style',
          description: 'Rename variable',
          suggestedFix: null,
        },
      ],
    });
    await createTestWorker(ctx, analyzer).drain();
    return { ...ctx, alice, bob, snippet, queued };
  }

  it('lets the owner re-run a finished review', async () => {
    const { app, alice, snippet, queued } = await setupReviewed();
    const firstReviewId = snippet.latestReview.id;

    const res = await request(app)
      .post(`/api/snippets/${snippet.id}/reviews`)
      .set('Cookie', alice.cookie)
      .expect(202);

    assert.equal(res.body.review.status, 'queued');
    assert.notEqual(res.body.review.id, firstReviewId);
    assert.equal(res.headers.location, `/api/reviews/${res.body.review.id}`);
    assert.deepEqual(queued, [firstReviewId, res.body.review.id]);

    const detail = await request(app).get(`/api/snippets/${snippet.id}`).set('Cookie', alice.cookie);
    assert.equal(detail.body.snippet.reviewStatus, 'queued');
    assert.equal(detail.body.snippet.latestReview.id, res.body.review.id);

    // Earlier reviews and their findings remain available.
    const old = await request(app).get(`/api/reviews/${firstReviewId}`).set('Cookie', alice.cookie);
    assert.equal(old.body.findings.length, 1);
  });

  it('forbids non-owners', async () => {
    const { app, bob, snippet } = await setupReviewed();
    const res = await request(app)
      .post(`/api/snippets/${snippet.id}/reviews`)
      .set('Cookie', bob.cookie)
      .expect(403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('rejects a re-run while a review is queued or in progress', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const snippet = await createSnippet(ctx.app, alice.cookie);

    const res = await request(ctx.app)
      .post(`/api/snippets/${snippet.id}/reviews`)
      .set('Cookie', alice.cookie)
      .expect(409);
    assert.equal(res.body.error.code, 'CONFLICT');
  });

  it('returns 404 for an unknown snippet', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    await request(app).post('/api/snippets/999/reviews').set('Cookie', cookie).expect(404);
  });

  it('enforces one active review per snippet at the database level', async () => {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const snippet = await createSnippet(ctx.app, alice.cookie);
    assert.throws(
      () =>
        ctx.db
          .prepare('INSERT INTO reviews (snippet_id, requested_by) VALUES (?, ?)')
          .run(snippet.id, alice.user.id),
      /UNIQUE constraint failed/,
    );
  });
});
