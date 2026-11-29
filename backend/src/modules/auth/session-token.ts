import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random token sent to the client. Only its hash is stored. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** A leaked sessions table can't be replayed: tokens are stored as SHA-256 hashes. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
