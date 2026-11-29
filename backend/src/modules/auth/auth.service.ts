import { Errors } from '../../lib/errors.ts';
import type { Logger } from '../../lib/logger.ts';
import type { AuthRepository } from './auth.repository.ts';
import type { LoginInput, RegisterInput } from './auth.schemas.ts';
import type { AuthUser, Session } from './auth.types.ts';
import { hashPassword, verifyPassword, type ScryptParams } from './password.ts';
import { generateSessionToken, hashSessionToken } from './session-token.ts';

export type AuthServiceDeps = {
  repository: AuthRepository;
  logger: Logger;
  sessionTtlMs: number;
  scryptParams: ScryptParams;
  now?: () => Date;
};

const INVALID_CREDENTIALS = 'Invalid email or password';

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === 'SQLITE_CONSTRAINT_UNIQUE';
}

export class AuthService {
  readonly #repo: AuthRepository;
  readonly #logger: Logger;
  readonly #sessionTtlMs: number;
  readonly #scryptParams: ScryptParams;
  readonly #now: () => Date;
  /** Verified against for unknown emails. Computed up front so the first lookup isn't slower. */
  readonly #dummyHash: Promise<string>;

  constructor(deps: AuthServiceDeps) {
    this.#repo = deps.repository;
    this.#logger = deps.logger.child({ module: 'auth' });
    this.#sessionTtlMs = deps.sessionTtlMs;
    this.#scryptParams = deps.scryptParams;
    this.#now = deps.now ?? (() => new Date());
    this.#dummyHash = hashPassword('dummy-password-for-timing', this.#scryptParams);
  }

  async register(input: RegisterInput): Promise<{ user: AuthUser; session: Session }> {
    const passwordHash = await hashPassword(input.password, this.#scryptParams);
    let user: AuthUser;
    try {
      user = this.#repo.createUser({
        email: input.email,
        displayName: input.displayName,
        passwordHash,
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('An account with this email already exists');
      throw err;
    }
    this.#logger.info({ userId: user.id }, 'User registered');
    return { user, session: this.#startSession(user.id) };
  }

  async login(input: LoginInput): Promise<{ user: AuthUser; session: Session }> {
    const credentials = this.#repo.findCredentialsByEmail(input.email);
    // Hash even for unknown emails so response time doesn't reveal which accounts exist.
    const storedHash = credentials?.passwordHash ?? (await this.#dummyHash);
    const valid = await verifyPassword(input.password, storedHash);

    if (!credentials || !valid) {
      this.#logger.warn(
        { userId: credentials?.user.id, reason: credentials ? 'wrong_password' : 'unknown_email' },
        'Login failed',
      );
      throw Errors.unauthorized(INVALID_CREDENTIALS);
    }

    this.#repo.deleteExpiredSessions(this.#now());
    this.#logger.info({ userId: credentials.user.id }, 'User logged in');
    return { user: credentials.user, session: this.#startSession(credentials.user.id) };
  }

  /** Returns the session's user, or undefined if the token is unknown or expired. */
  authenticate(token: string): AuthUser | undefined {
    return this.#repo.findUserBySession(hashSessionToken(token), this.#now());
  }

  logout(token: string): void {
    if (this.#repo.deleteSession(hashSessionToken(token))) {
      this.#logger.info('Session ended');
    }
  }

  #startSession(userId: number): Session {
    const token = generateSessionToken();
    const expiresAt = new Date(this.#now().getTime() + this.#sessionTtlMs);
    this.#repo.createSession(hashSessionToken(token), userId, expiresAt);
    return { token, expiresAt };
  }
}
