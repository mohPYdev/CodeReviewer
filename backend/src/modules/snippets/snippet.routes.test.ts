import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createTestContext, parseLogs, registerUser } from '../../test/helpers.ts';
import { MAX_CODE_LINES } from './snippet.schemas.ts';

const SNIPPET = {
  title: 'Sum numbers',
  language: 'python',
  code: 'def total(xs):\n\treturn sum(xs)\n',
};

describe('snippets: authentication', () => {
  it('requires a session for every endpoint', async () => {
    const { app } = createTestContext();
    await request(app).get('/api/snippets').expect(401);
    await request(app).get('/api/snippets/languages').expect(401);
    await request(app).get('/api/snippets/1').expect(401);
    await request(app).post('/api/snippets').send(SNIPPET).expect(401);
  });
});

describe('POST /api/snippets', () => {
  it('creates the snippet with a queued review', async () => {
    const { app, db } = createTestContext();
    const { user, cookie } = await registerUser(app);

    const res = await request(app).post('/api/snippets').set('Cookie', cookie).send(SNIPPET).expect(201);
    const { snippet } = res.body;

    assert.equal(res.headers.location, `/api/snippets/${snippet.id}`);
    assert.equal(snippet.title, SNIPPET.title);
    assert.equal(snippet.language, 'python');
    assert.equal(snippet.code, SNIPPET.code, 'code (incl. tabs/newlines) is stored verbatim');
    assert.equal(snippet.lineCount, 3);
    assert.equal(snippet.reviewStatus, 'queued');
    assert.deepEqual(snippet.owner, { id: user.id, displayName: user.displayName });
    assert.equal(snippet.latestReview.status, 'queued');
    assert.equal(snippet.latestReview.requestedBy, user.id);

    const reviews = db.prepare('SELECT snippet_id, status FROM reviews').all();
    assert.deepEqual(reviews, [{ snippet_id: snippet.id, status: 'queued' }]);
  });

  it('notifies the review queue after committing', async () => {
    const queued: number[] = [];
    const { app } = createTestContext({}, { onReviewQueued: (id) => queued.push(id) });
    const { cookie } = await registerUser(app);

    const res = await request(app).post('/api/snippets').set('Cookie', cookie).send(SNIPPET).expect(201);
    assert.deepEqual(queued, [res.body.snippet.latestReview.id]);
  });

  it('normalizes Windows line endings so line numbers stay consistent', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    const res = await request(app)
      .post('/api/snippets')
      .set('Cookie', cookie)
      .send({ ...SNIPPET, code: 'a = 1\r\nb = 2\rc = 3' })
      .expect(201);
    assert.equal(res.body.snippet.code, 'a = 1\nb = 2\nc = 3');
    assert.equal(res.body.snippet.lineCount, 3);
  });

  it('rejects invalid input with field details', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...SNIPPET, title: '   ' }, 'title'],
      [{ ...SNIPPET, language: 'cobol' }, 'language'],
      [{ ...SNIPPET, code: ' \n\t ' }, 'code'],
      [{ ...SNIPPET, code: 'x\n'.repeat(MAX_CODE_LINES + 1) }, 'code'],
      [{ title: SNIPPET.title, language: SNIPPET.language }, 'code'],
    ];
    for (const [body, field] of cases) {
      const res = await request(app).post('/api/snippets').set('Cookie', cookie).send(body).expect(400);
      assert.ok(res.body.error.details[field], `expected an error for ${field}`);
    }
  });

  it('creates nothing if queuing the review fails', async () => {
    const { app, db } = createTestContext();
    const { cookie } = await registerUser(app);
    db.exec('DROP TABLE reviews'); // Force the second insert in the transaction to fail.

    await request(app).post('/api/snippets').set('Cookie', cookie).send(SNIPPET).expect(500);
    assert.equal(db.prepare('SELECT COUNT(*) FROM snippets').pluck().get(), 0);
  });

  it('logs creation with ids but not the code', async () => {
    const { app, logs } = createTestContext();
    const { user, cookie } = await registerUser(app);
    const secretCode = 'API_KEY = "do-not-log-me"';
    const res = await request(app)
      .post('/api/snippets')
      .set('Cookie', cookie)
      .send({ ...SNIPPET, code: secretCode })
      .expect(201);

    const entry = parseLogs(logs).find((l) => l.msg === 'Snippet created, review queued');
    assert.equal(entry?.snippetId, res.body.snippet.id);
    assert.equal(entry?.userId, user.id);
    assert.ok(!logs.join('\n').includes('do-not-log-me'));
  });
});

describe('GET /api/snippets/:id', () => {
  it('returns the snippet to any authenticated user', async () => {
    const { app } = createTestContext();
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const created = await request(app).post('/api/snippets').set('Cookie', alice.cookie).send(SNIPPET);

    const res = await request(app)
      .get(`/api/snippets/${created.body.snippet.id}`)
      .set('Cookie', bob.cookie)
      .expect(200);
    assert.equal(res.body.snippet.code, SNIPPET.code);
    assert.equal(res.body.snippet.owner.id, alice.user.id);
  });

  it('returns 404 for an unknown snippet and 400 for a malformed id', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    await request(app).get('/api/snippets/999').set('Cookie', cookie).expect(404);
    await request(app).get('/api/snippets/abc').set('Cookie', cookie).expect(400);
  });
});

describe('GET /api/snippets', () => {
  async function seed() {
    const ctx = createTestContext();
    const alice = await registerUser(ctx.app);
    const bob = await registerUser(ctx.app);
    const create = (cookie: string, title: string, language: string) =>
      request(ctx.app)
        .post('/api/snippets')
        .set('Cookie', cookie)
        .send({ title, language, code: 'x' })
        .expect(201);
    await create(alice.cookie, 'A1', 'python');
    await create(alice.cookie, 'A2', 'typescript');
    await create(bob.cookie, 'B1', 'python');
    // Simulate a finished review for one snippet.
    ctx.db.prepare("UPDATE snippets SET review_status = 'reviewed' WHERE title = 'A1'").run();
    return { ...ctx, alice, bob };
  }

  const titles = (res: request.Response) => res.body.snippets.map((s: { title: string }) => s.title);

  it('lists newest first with metadata only (no code)', async () => {
    const { app, alice } = await seed();
    const res = await request(app).get('/api/snippets').set('Cookie', alice.cookie).expect(200);
    assert.deepEqual(titles(res), ['B1', 'A2', 'A1']);
    assert.equal(res.body.total, 3);
    assert.ok(!('code' in res.body.snippets[0]));
    assert.deepEqual(Object.keys(res.body.snippets[0]).sort(), [
      'createdAt', 'id', 'language', 'lineCount', 'openFindingCount', 'owner', 'reviewStatus', 'state', 'title',
    ]);
  });

  it('filters by language, status, and ownership, combined with AND', async () => {
    const { app, alice } = await seed();
    const get = (query: string) =>
      request(app).get(`/api/snippets?${query}`).set('Cookie', alice.cookie).expect(200);

    assert.deepEqual(titles(await get('language=python')), ['B1', 'A1']);
    assert.deepEqual(titles(await get('status=reviewed')), ['A1']);
    assert.deepEqual(titles(await get('status=queued')), ['B1', 'A2']);
    assert.deepEqual(titles(await get('mine=true')), ['A2', 'A1']);
    assert.deepEqual(titles(await get('mine=true&language=python&status=queued')), []);
    assert.equal((await get('language=python')).body.total, 2);
  });

  it('paginates with limit and offset', async () => {
    const { app, alice } = await seed();
    const res = await request(app)
      .get('/api/snippets?limit=2&offset=1')
      .set('Cookie', alice.cookie)
      .expect(200);
    assert.deepEqual(titles(res), ['A2', 'A1']);
    assert.equal(res.body.total, 3);
    assert.equal(res.body.limit, 2);
    assert.equal(res.body.offset, 1);
  });

  it('rejects invalid filters', async () => {
    const { app, alice } = await seed();
    for (const query of ['language=cobol', 'status=done', 'state=resolved', 'limit=0', 'limit=101', 'offset=-1', 'mine=yes']) {
      await request(app).get(`/api/snippets?${query}`).set('Cookie', alice.cookie).expect(400);
    }
  });
});

describe('GET /api/snippets/languages', () => {
  it('lists supported languages', async () => {
    const { app } = createTestContext();
    const { cookie } = await registerUser(app);
    const res = await request(app).get('/api/snippets/languages').set('Cookie', cookie).expect(200);
    assert.ok(res.body.languages.includes('python'));
    assert.ok(res.body.languages.includes('typescript'));
  });
});
