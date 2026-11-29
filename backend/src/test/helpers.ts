import { Writable } from 'node:stream';
import { createApp } from '../app.ts';
import { loadConfig, type Config } from '../config.ts';
import { migrate, openDatabase } from '../db/database.ts';
import { createLogger } from '../lib/logger.ts';

/** Builds an app backed by a fresh in-memory database, capturing log lines for assertions. */
export function createTestContext(overrides: Partial<Config> = {}) {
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
  const app = createApp({ config, db, logger });
  return { app, config, db, logger, logs };
}
