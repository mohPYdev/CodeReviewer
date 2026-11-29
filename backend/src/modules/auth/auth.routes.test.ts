import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createTestContext } from '../../test/helpers.ts';

const ALICE = { email: 'alice@example.com', displayName: 'Alice', password: 's3cret-passw0rd' };

function sessionCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith('sid='));
  assert.ok(sid, 'expected a sid cookie');
  return sid;
}

function cookieValue(setCookie: string): string {
  return setCookie.split(';')[0];
}

describe('POST /api/auth/register', () => {
  it('creates the user, starts a session, and never returns credentials', async () => {
    const { app } = createTestContext();
    const res = await request(app).post('/api/auth/register').send(ALICE).expect(201);

    assert.equal(res.body.user.email, ALICE.email);
    assert.equal(res.body.user.displayName, ALICE.displayName);
    assert.equal(typeof res.body.user.id, 'number');
    assert.ok(!('password' in res.body.user));
    assert.ok(!('passwordHash' in res.body.user));

    const cookie = sessionCookie(res);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
  });

  it('normalizes the email address', async () => {
    const { app } = createTestContext();
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...ALICE, email: '  Alice@Example.COM ' })
      .expect(201);
    assert.equal(res.body.user.email, 'alice@example.com');
  });

  it('stores a password hash, not the password', async () => {
    const { app, db } = createTestContext();
    await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const stored = db.prepare('SELECT password_hash FROM users').pluck().get() as string;
    assert.ok(stored.startsWith('scrypt$'));
    assert.ok(!stored.includes(ALICE.password));
  });

  it('rejects invalid input with field details', async () => {
    const { app } = createTestContext();
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'not-an-email', displayName: '', password: 'short' })
      .expect(400);
    assert.equal(res.body.error.code, 'BAD_REQUEST');
    assert.deepEqual(Object.keys(res.body.error.details).sort(), ['displayName', 'email', 'password']);
  });

  it('rejects a duplicate email regardless of case', async () => {
    const { app } = createTestContext();
    await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...ALICE, email: 'ALICE@example.com' })
      .expect(409);
    assert.equal(res.body.error.code, 'CONFLICT');
  });
});

describe('POST /api/auth/login', () => {
  it('starts a session for valid credentials', async () => {
    const { app } = createTestContext();
    await request(app).post('/api/auth/register').send(ALICE).expect(201);

    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/login')
      .send({ email: ALICE.email, password: ALICE.password })
      .expect(200);
    assert.equal(res.body.user.email, ALICE.email);

    const me = await agent.get('/api/auth/me').expect(200);
    assert.equal(me.body.user.email, ALICE.email);
  });

  it('gives the same response for a wrong password and an unknown email', async () => {
    const { app } = createTestContext();
    await request(app).post('/api/auth/register').send(ALICE).expect(201);

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: ALICE.email, password: 'wrong-password' })
      .expect(401);
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password' })
      .expect(401);

    assert.deepEqual(wrongPassword.body, unknownEmail.body);
    assert.equal(wrongPassword.body.error.message, 'Invalid email or password');
    assert.equal(wrongPassword.headers['set-cookie'], undefined);
  });

  it('rate-limits repeated failed attempts', async () => {
    const { app } = createTestContext({ authRateLimit: { max: 3, windowMs: 60_000 } });
    const attempt = () =>
      request(app).post('/api/auth/login').send({ email: ALICE.email, password: 'wrong-password' });

    for (let i = 0; i < 3; i++) await attempt().expect(401);
    const blocked = await attempt().expect(429);
    assert.equal(blocked.body.error.code, 'TOO_MANY_REQUESTS');
  });

  it('does not count successful logins toward the rate limit', async () => {
    const { app } = createTestContext({ authRateLimit: { max: 2, windowMs: 60_000 } });
    // Registration has its own limiter; one call stays under it.
    await request(app).post('/api/auth/register').send(ALICE).expect(201);
    for (let i = 0; i < 4; i++) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: ALICE.email, password: ALICE.password })
        .expect(200);
    }
  });
});

describe('sessions', () => {
  it('requires a session for /me', async () => {
    const { app } = createTestContext();
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').set('Cookie', 'sid=forged-token').expect(401);
  });

  it('stores only a hash of the session token', async () => {
    const { app, db } = createTestContext();
    const res = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const token = cookieValue(sessionCookie(res)).slice('sid='.length);
    const stored = db.prepare('SELECT token_hash FROM sessions').pluck().get() as string;
    assert.notEqual(stored, token);
    assert.match(stored, /^[0-9a-f]{64}$/);
  });

  it('invalidates the session on logout', async () => {
    const { app } = createTestContext();
    const res = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const cookie = cookieValue(sessionCookie(res));

    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
    const logout = await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
    assert.match(sessionCookie(logout), /Expires=Thu, 01 Jan 1970/);

    // The old token no longer works even if a client kept it.
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('allows logout without a session', async () => {
    const { app } = createTestContext();
    await request(app).post('/api/auth/logout').expect(204);
  });

  it('rejects expired sessions', async () => {
    const { app, db } = createTestContext();
    const res = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const cookie = cookieValue(sessionCookie(res));

    db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('sets the Secure flag when configured', async () => {
    const { app, config } = createTestContext();
    const secureApp = createTestContext({ session: { ...config.session, cookieSecure: true } }).app;
    const insecure = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const secure = await request(secureApp).post('/api/auth/register').send(ALICE).expect(201);
    assert.doesNotMatch(sessionCookie(insecure), /Secure/);
    assert.match(sessionCookie(secure), /Secure/);
  });
});

describe('auth logging', () => {
  it('logs auth events without leaking passwords or tokens', async () => {
    const { app, logs } = createTestContext();
    const res = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const token = cookieValue(sessionCookie(res)).slice('sid='.length);
    await request(app).post('/api/auth/login').send({ email: ALICE.email, password: 'wrong' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: ALICE.email, password: ALICE.password }).expect(200);

    const output = logs.join('\n');
    assert.match(output, /User registered/);
    assert.match(output, /Login failed/);
    assert.match(output, /User logged in/);
    assert.ok(!output.includes(ALICE.password), 'password leaked into logs');
    assert.ok(!output.includes(token), 'session token leaked into logs');
  });

  it('tags service and request logs with the request id and user id', async () => {
    const { app, logs } = createTestContext();
    const reg = await request(app).post('/api/auth/register').send(ALICE).expect(201);
    const userId = reg.body.user.id;
    const cookie = cookieValue(sessionCookie(reg));

    const failed = await request(app)
      .post('/api/auth/login')
      .send({ email: ALICE.email, password: 'wrong' })
      .set('X-Request-Id', 'login-req-1')
      .expect(401);
    assert.equal(failed.headers['x-request-id'], 'login-req-1');
    const loginFailed = logs.map((l) => JSON.parse(l)).find((l) => l.msg === 'Login failed');
    assert.equal(loginFailed?.reqId, 'login-req-1');

    await request(app).get('/api/auth/me').set('Cookie', cookie).set('X-Request-Id', 'me-req-1');
    const meLog = logs
      .map((l) => JSON.parse(l))
      .find((l) => l.reqId === 'me-req-1' && l.msg === 'request completed');
    assert.equal(meLog?.userId, userId);
  });
});
