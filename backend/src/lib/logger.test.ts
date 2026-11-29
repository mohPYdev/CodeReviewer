import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { createLogger } from './logger.ts';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { lines, logger: createLogger({ level: 'info' }, stream) };
}

describe('logger', () => {
  it('writes collector-friendly JSON: level labels and ISO timestamps', () => {
    const { lines, logger } = capture();
    logger.warn({ reviewId: 7 }, 'Something happened');
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.level, 'warn');
    assert.equal(entry.msg, 'Something happened');
    assert.equal(entry.reviewId, 7);
    assert.ok(!Number.isNaN(Date.parse(entry.time)), `expected ISO time, got ${entry.time}`);
  });

  it('redacts credentials', () => {
    const { lines, logger } = capture();
    logger.info({ user: { password: 'hunter2' }, apiKey: 'sk-ant-secret' }, 'login');
    const output = lines.join('\n');
    assert.ok(!output.includes('hunter2'));
    assert.ok(!output.includes('sk-ant-secret'));
  });
});
