import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import {
  createReviewedSnippet,
  createTestContext,
  parseLogs,
  registerUser,
} from '../../test/helpers.ts';

async function setup() {
  const ctx = createTestContext();
  const alice = await registerUser(ctx.app);
  const bob = await registerUser(ctx.app);
  const { reviewId, findings } = await createReviewedSnippet(ctx, alice.cookie);
  return { ...ctx, alice, bob, reviewId, finding: findings[0] };
}

describe('PATCH /api/findings/:id', () => {
  it('accepts a finding, recording who and when', async () => {
    const { app, alice, finding } = await setup();
    assert.equal(finding.resolution, 'open');

    const res = await request(app)
      .patch(`/api/findings/${finding.id}`)
      .set('Cookie', alice.cookie)
      .send({ resolution: 'accepted' })
      .expect(200);

    assert.equal(res.body.finding.resolution, 'accepted');
    assert.equal(res.body.finding.resolvedBy, alice.user.id);
    assert.equal(res.body.finding.resolvedByName, alice.user.displayName);
    assert.ok(Date.parse(res.body.finding.resolvedAt));
  });

  it('persists the resolution (survives reloads)', async () => {
    const { app, alice, reviewId, finding } = await setup();
    await request(app)
      .patch(`/api/findings/${finding.id}`)
      .set('Cookie', alice.cookie)
      .send({ resolution: 'dismissed' })
      .expect(200);

    const review = await request(app).get(`/api/reviews/${reviewId}`).set('Cookie', alice.cookie);
    assert.equal(review.body.findings[0].resolution, 'dismissed');
  });

  it('reopening clears who resolved it', async () => {
    const { app, alice, finding } = await setup();
    const patch = (resolution: string) =>
      request(app)
        .patch(`/api/findings/${finding.id}`)
        .set('Cookie', alice.cookie)
        .send({ resolution })
        .expect(200);

    await patch('accepted');
    const reopened = await patch('open');
    assert.equal(reopened.body.finding.resolution, 'open');
    assert.equal(reopened.body.finding.resolvedBy, null);
    assert.equal(reopened.body.finding.resolvedAt, null);
    assert.equal(reopened.body.finding.resolvedByName, null);
  });

  it('lets any authenticated user triage, recording who did it', async () => {
    const { app, bob, finding } = await setup();
    const res = await request(app)
      .patch(`/api/findings/${finding.id}`)
      .set('Cookie', bob.cookie)
      .send({ resolution: 'dismissed' })
      .expect(200);
    assert.equal(res.body.finding.resolvedBy, bob.user.id);
    assert.equal(res.body.finding.resolvedByName, bob.user.displayName);
  });

  it('validates input and existence', async () => {
    const { app, alice, finding } = await setup();
    await request(app).patch(`/api/findings/${finding.id}`).send({ resolution: 'accepted' }).expect(401);
    await request(app)
      .patch(`/api/findings/${finding.id}`)
      .set('Cookie', alice.cookie)
      .send({ resolution: 'ignored' })
      .expect(400);
    await request(app)
      .patch('/api/findings/999')
      .set('Cookie', alice.cookie)
      .send({ resolution: 'accepted' })
      .expect(404);
  });

  it('logs changes, and is a no-op when the resolution is unchanged', async () => {
    const { app, alice, finding, logs } = await setup();
    const accept = () =>
      request(app)
        .patch(`/api/findings/${finding.id}`)
        .set('Cookie', alice.cookie)
        .send({ resolution: 'accepted' })
        .expect(200);
    await accept();
    await accept();

    const changes = parseLogs(logs).filter((l) => l.msg === 'Finding resolution changed');
    assert.equal(changes.length, 1);
    assert.equal(changes[0].findingId, finding.id);
    assert.equal(changes[0].from, 'open');
    assert.equal(changes[0].to, 'accepted');
  });
});
