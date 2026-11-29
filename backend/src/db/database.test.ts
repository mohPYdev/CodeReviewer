import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLogger } from '../lib/logger.ts';
import { migrate, openDatabase } from './database.ts';
import { migrations } from './migrations.ts';

const logger = createLogger({ level: 'silent' });

describe('migrate', () => {
  it('applies all migrations to a fresh database', () => {
    const db = openDatabase(':memory:');
    migrate(db, logger);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
    assert.ok(tables.includes('users'));
    assert.ok(tables.includes('sessions'));
    assert.ok(tables.includes('snippets'));
    assert.ok(tables.includes('reviews'));
  });

  it('is idempotent', () => {
    const db = openDatabase(':memory:');
    migrate(db, logger);
    migrate(db, logger);
    const count = db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get();
    assert.equal(count, migrations.length);
  });

  it('rolls back a failing migration and records nothing', () => {
    const db = openDatabase(':memory:');
    const broken = [{ id: 1, name: 'broken', sql: 'CREATE TABLE ok (id INTEGER); NOT VALID SQL;' }];
    assert.throws(() => migrate(db, logger, broken));
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ok'").all().length, 0);
    assert.equal(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get(), 0);
  });
});
