import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  createReviewedSnippet,
  createTestContext,
  parseLogs,
  registerUser,
} from '../../test/helpers.ts';
import { MAX_COMMENT_LENGTH } from './comment.routes.ts';

async function setup() {
  const ctx = createTestContext();
  const alice = await registerUser(ctx.app, { displayName: 'Alice' });
  const bob = await registerUser(ctx.app, { displayName: 'Bob' });
  const { reviewId, findings } = await createReviewedSnippet(ctx, alice.cookie);
  const finding = findings[0];

  const comment = (cookie: string, body: unknown, findingId = finding.id) =>
    request(ctx.app).post(`/api/findings/${findingId}/comments`).set('Cookie', cookie).send({ body });

  return { ...ctx, alice, bob, reviewId, finding, comment };
}

describe('finding comment threads', () => {
  it('lets any authenticated user comment, listed oldest first with authors', async () => {
    const { app, alice, bob, finding, comment } = await setup();
    const first = await comment(alice.cookie, 'Is this really a bug?').expect(201);
    await comment(bob.cookie, '  Yes: it fails on empty input.  ').expect(201);

    assert.equal(first.body.comment.author.displayName, 'Alice');
    assert.equal(first.body.comment.editedAt, null);

    const res = await request(app)
      .get(`/api/findings/${finding.id}/comments`)
      .set('Cookie', bob.cookie)
      .expect(200);
    assert.deepEqual(
      res.body.comments.map((c: { author: { displayName: string }; body: string }) => [
        c.author.displayName,
        c.body,
      ]),
      [
        ['Alice', 'Is this really a bug?'],
        ['Bob', 'Yes: it fails on empty input.'],
      ],
    );
  });

  it('stores markup as plain text, unmodified', async () => {
    const { comment, alice } = await setup();
    const body = '<script>alert(1)</script> use `x.strip()`';
    const res = await comment(alice.cookie, body).expect(201);
    assert.equal(res.body.comment.body, body);
  });

  it('exposes the comment count on the review findings', async () => {
    const { app, alice, bob, reviewId, comment } = await setup();
    await comment(alice.cookie, 'one').expect(201);
    await comment(bob.cookie, 'two').expect(201);

    const review = await request(app).get(`/api/reviews/${reviewId}`).set('Cookie', alice.cookie);
    assert.equal(review.body.findings[0].commentCount, 2);
  });

  it('validates the body and the finding', async () => {
    const { app, alice, finding, comment } = await setup();
    await comment(alice.cookie, '   ').expect(400);
    await comment(alice.cookie, 'x'.repeat(MAX_COMMENT_LENGTH + 1)).expect(400);
    await comment(alice.cookie, 42).expect(400);
    await comment(alice.cookie, 'hello', 999).expect(404);
    await request(app).get('/api/findings/999/comments').set('Cookie', alice.cookie).expect(404);
    await request(app).post(`/api/findings/${finding.id}/comments`).send({ body: 'hi' }).expect(401);
  });

  it('lets authors edit their own comments and marks them edited', async () => {
    const { app, alice, comment } = await setup();
    const created = await comment(alice.cookie, 'typo').expect(201);

    const res = await request(app)
      .patch(`/api/comments/${created.body.comment.id}`)
      .set('Cookie', alice.cookie)
      .send({ body: 'fixed' })
      .expect(200);
    assert.equal(res.body.comment.body, 'fixed');
    assert.ok(Date.parse(res.body.comment.editedAt));
  });

  it('lets authors delete their own comments', async () => {
    const { app, alice, finding, comment } = await setup();
    const created = await comment(alice.cookie, 'temporary').expect(201);
    const id = created.body.comment.id;

    await request(app).delete(`/api/comments/${id}`).set('Cookie', alice.cookie).expect(204);
    await request(app).delete(`/api/comments/${id}`).set('Cookie', alice.cookie).expect(404);
    const list = await request(app).get(`/api/findings/${finding.id}/comments`).set('Cookie', alice.cookie);
    assert.deepEqual(list.body.comments, []);
  });

  it("forbids editing or deleting someone else's comment", async () => {
    const { app, alice, bob, comment } = await setup();
    const created = await comment(alice.cookie, "Alice's comment").expect(201);
    const id = created.body.comment.id;

    await request(app).patch(`/api/comments/${id}`).set('Cookie', bob.cookie).send({ body: 'hijacked' }).expect(403);
    await request(app).delete(`/api/comments/${id}`).set('Cookie', bob.cookie).expect(403);
  });

  it('logs comment events without the comment text', async () => {
    const { alice, comment, logs, finding } = await setup();
    const created = await comment(alice.cookie, 'private thoughts here').expect(201);

    const entry = parseLogs(logs).find((l) => l.msg === 'Comment created');
    assert.equal(entry?.commentId, created.body.comment.id);
    assert.equal(entry?.findingId, finding.id);
    assert.ok(!logs.join('\n').includes('private thoughts here'));
  });
});
