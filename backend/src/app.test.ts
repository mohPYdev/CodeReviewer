import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createTestContext } from './test/helpers.ts';

describe('app', () => {
  it('reports health', async () => {
    const { app } = createTestContext();
    const res = await request(app).get('/api/health').expect(200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  it('returns a consistent error shape for unknown routes', async () => {
    const { app } = createTestContext();
    const res = await request(app).get('/api/does-not-exist').expect(404);
    assert.deepEqual(res.body, { error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  it('rejects malformed JSON with 400', async () => {
    const { app } = createTestContext();
    const res = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    assert.equal(res.body.error.code, 'BAD_REQUEST');
  });

  it('generates a request id, or propagates a valid incoming one', async () => {
    const { app } = createTestContext();
    const generated = await request(app).get('/api/health');
    assert.match(generated.headers['x-request-id'], /^[0-9a-f-]{36}$/);

    const propagated = await request(app).get('/api/health').set('X-Request-Id', 'trace-123');
    assert.equal(propagated.headers['x-request-id'], 'trace-123');

    const rejected = await request(app).get('/api/health').set('X-Request-Id', 'bad id!');
    assert.notEqual(rejected.headers['x-request-id'], 'bad id!');
  });

  it('hides internal error details from clients and logs them', async () => {
    const { app, db, logs } = createTestContext();
    db.close(); // Force the health check query to throw.
    const res = await request(app).get('/api/health').expect(500);
    assert.deepEqual(res.body, {
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    assert.ok(logs.some((line) => line.includes('Unhandled error')));
  });
});
