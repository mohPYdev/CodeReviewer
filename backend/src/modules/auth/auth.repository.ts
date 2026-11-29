import type { DB } from '../../db/database.ts';
import type { AuthUser } from './auth.types.ts';

type UserRow = {
  id: number;
  email: string;
  display_name: string;
  created_at: string;
};

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
  };
}

/** SQL access for users and sessions. No business rules live here. */
export class AuthRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  createUser(input: { email: string; displayName: string; passwordHash: string }): AuthUser {
    const row = this.#db
      .prepare(
        `INSERT INTO users (email, display_name, password_hash)
         VALUES (@email, @displayName, @passwordHash)
         RETURNING id, email, display_name, created_at`,
      )
      .get(input) as UserRow;
    return toAuthUser(row);
  }

  findCredentialsByEmail(email: string): { user: AuthUser; passwordHash: string } | undefined {
    const row = this.#db
      .prepare(
        `SELECT id, email, display_name, created_at, password_hash
         FROM users WHERE email = ?`,
      )
      .get(email) as (UserRow & { password_hash: string }) | undefined;
    return row ? { user: toAuthUser(row), passwordHash: row.password_hash } : undefined;
  }

  createSession(tokenHash: string, userId: number, expiresAt: Date): void {
    this.#db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(tokenHash, userId, expiresAt.toISOString());
  }

  findUserBySession(tokenHash: string, now: Date): AuthUser | undefined {
    const row = this.#db
      .prepare(
        `SELECT u.id, u.email, u.display_name, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(tokenHash, now.toISOString()) as UserRow | undefined;
    return row ? toAuthUser(row) : undefined;
  }

  deleteSession(tokenHash: string): boolean {
    return this.#db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash).changes > 0;
  }

  deleteExpiredSessions(now: Date): number {
    return this.#db
      .prepare('DELETE FROM sessions WHERE expires_at <= ?')
      .run(now.toISOString()).changes;
  }
}
