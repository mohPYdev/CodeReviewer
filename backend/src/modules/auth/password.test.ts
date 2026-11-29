import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashPassword, verifyPassword, type ScryptParams } from './password.ts';

// Low cost keeps tests fast; production uses DEFAULT_SCRYPT_PARAMS.
const FAST: ScryptParams = { N: 1024, r: 8, p: 1 };

describe('password hashing', () => {
  it('verifies the correct password', async () => {
    const hash = await hashPassword('correct horse battery staple', FAST);
    assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery staple', FAST);
    assert.equal(await verifyPassword('Correct horse battery staple', hash), false);
  });

  it('uses a unique salt per hash and never contains the plaintext', async () => {
    const [a, b] = await Promise.all([
      hashPassword('same-password', FAST),
      hashPassword('same-password', FAST),
    ]);
    assert.notEqual(a, b);
    assert.ok(!a.includes('same-password'));
  });

  it('encodes its parameters so they can be changed later', async () => {
    const hash = await hashPassword('pw-12345678', { N: 2048, r: 8, p: 1 });
    assert.match(hash, /^scrypt\$2048\$8\$1\$/);
    assert.equal(await verifyPassword('pw-12345678', hash), true);
  });

  it('treats Unicode-equivalent passwords as equal', async () => {
    const hash = await hashPassword('café-password', FAST); // precomposed é
    assert.equal(await verifyPassword('café-password', hash), true); // e + combining accent
  });

  it('never verifies malformed hashes', async () => {
    for (const stored of ['', 'plain', 'bcrypt$1$2$3$a$b', 'scrypt$x$8$1$c2FsdA==$a2V5', 'scrypt$1024$8$1$c2FsdA==$']) {
      assert.equal(await verifyPassword('anything', stored), false, stored);
    }
  });
});
