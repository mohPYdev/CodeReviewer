import type { Express } from 'express';
import { Writable } from 'node:stream';
import request from 'supertest';
import { createApp, type AppDeps } from '../app.ts';
import { loadConfig, type Config } from '../config.ts';
import { migrate, openDatabase } from '../db/database.ts';
import { createLogger } from '../lib/logger.ts';
import type { AuthUser } from '../modules/auth/auth.types.ts';
import { FindingRepository } from '../modules/reviews/finding.repository.ts';
import { ReviewRepository } from '../modules/reviews/review.repository.ts';
import { ReviewWorker } from '../modules/reviews/review-worker.ts';
import type {
  AnalysisInput,
  AnalysisResult,
  ReviewAnalyzer,
} from '../modules/reviews/review.types.ts';
import { SnippetRepository } from '../modules/snippets/snippet.repository.ts';

/** Builds an app backed by a fresh in-memory database, capturing log lines for assertions. */
export function createTestContext(
  overrides: Partial<Config> = {},
  options: Pick<AppDeps, 'onReviewQueued'> = {},
) {
  const config: Config = {
    ...loadConfig({ NODE_ENV: 'test' }),
    // Low hashing cost keeps tests fast; production uses DEFAULT_SCRYPT_PARAMS.
    passwordHashing: { N: 1024, r: 8, p: 1 },
    ...overrides,
  };
  const logs: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });
  const logger = createLogger({ level: 'debug' }, stream);
  const db = openDatabase(':memory:');
  migrate(db, logger);
  const app = createApp({ config, db, logger, ...options });
  return { app, config, db, logger, logs };
}

let userCounter = 0;

/** Registers a user and returns it with a ready-to-use Cookie header value. */
export async function registerUser(
  app: Express,
  overrides: { email?: string; displayName?: string; password?: string } = {},
): Promise<{ user: AuthUser; cookie: string }> {
  userCounter += 1;
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      email: `user${userCounter}@example.com`,
      displayName: `User ${userCounter}`,
      password: 'password-123',
      ...overrides,
    })
    .expect(201);
  const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = setCookie.find((c) => c.startsWith('sid='));
  if (!sid) throw new Error('register did not set a session cookie');
  return { user: res.body.user, cookie: sid.split(';')[0] };
}

/** Parsed JSON log lines. */
export function parseLogs(logs: string[]): Array<Record<string, unknown>> {
  return logs.map((line) => JSON.parse(line));
}

/** Scriptable stand-in for the Claude analyzer. */
export class FakeAnalyzer implements ReviewAnalyzer {
  readonly calls: AnalysisInput[] = [];
  handler: (input: AnalysisInput) => Promise<AnalysisResult> = async () => ({
    model: 'fake-model',
    findings: [],
  });

  analyze(input: AnalysisInput): Promise<AnalysisResult> {
    this.calls.push(input);
    return this.handler(input);
  }
}

/** A review worker over the test context's database. */
export function createTestWorker(
  ctx: ReturnType<typeof createTestContext>,
  analyzer: ReviewAnalyzer,
  overrides: { concurrency?: number; pollIntervalMs?: number } = {},
): ReviewWorker {
  return new ReviewWorker({
    db: ctx.db,
    reviews: new ReviewRepository(ctx.db),
    findings: new FindingRepository(ctx.db),
    snippets: new SnippetRepository(ctx.db),
    analyzer,
    logger: ctx.logger,
    pollIntervalMs: overrides.pollIntervalMs ?? 60_000,
    concurrency: overrides.concurrency ?? 2,
  });
}

/** Creates a snippet via the API and returns it. */
export async function createSnippet(
  app: Express,
  cookie: string,
  overrides: { title?: string; language?: string; code?: string } = {},
) {
  const res = await request(app)
    .post('/api/snippets')
    .set('Cookie', cookie)
    .send({ title: 'Snippet', language: 'python', code: 'a = 1\nb = 2\nc = 3', ...overrides })
    .expect(201);
  return res.body.snippet;
}
