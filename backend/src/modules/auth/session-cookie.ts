import type { CookieOptions, Response } from 'express';
import type { Session } from './auth.types.ts';

export const SESSION_COOKIE = 'sid';

function baseOptions(secure: boolean): CookieOptions {
  // HttpOnly: no JS access. SameSite=Lax: not sent on cross-site POSTs (CSRF mitigation).
  return { httpOnly: true, sameSite: 'lax', secure, path: '/' };
}

export function setSessionCookie(res: Response, session: Session, secure: boolean): void {
  res.cookie(SESSION_COOKIE, session.token, { ...baseOptions(secure), expires: session.expiresAt });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie(SESSION_COOKIE, baseOptions(secure));
}
