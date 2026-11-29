import type { AuthUser } from '../modules/auth/auth.types.ts';

declare global {
  namespace Express {
    interface Request {
      /** Set by the requireAuth middleware. */
      user?: AuthUser;
    }
  }
}

export {};
