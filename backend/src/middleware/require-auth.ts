import type { RequestHandler } from 'express';
import { Errors } from '../lib/errors.ts';
import { getRequestContext } from '../lib/request-context.ts';
import type { AuthService } from '../modules/auth/auth.service.ts';
import { SESSION_COOKIE } from '../modules/auth/session-cookie.ts';

/** Rejects requests without a valid session; otherwise sets req.user and tags logs with userId. */
export function createRequireAuth(authService: AuthService): RequestHandler {
  return (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const user = typeof token === 'string' ? authService.authenticate(token) : undefined;
    if (!user) {
      next(Errors.unauthorized());
      return;
    }
    req.user = user;
    const context = getRequestContext();
    if (context) context.userId = user.id;
    next();
  };
}
