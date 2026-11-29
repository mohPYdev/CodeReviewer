import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Config } from '../../config.ts';
import { Errors } from '../../lib/errors.ts';
import { loginSchema, registerSchema } from './auth.schemas.ts';
import type { AuthService } from './auth.service.ts';
import { SESSION_COOKIE, clearSessionCookie, setSessionCookie } from './session-cookie.ts';

type AuthRouterDeps = {
  authService: AuthService;
  requireAuth: RequestHandler;
  config: Config;
};

export function createAuthRouter({ authService, requireAuth, config }: AuthRouterDeps): Router {
  const router = Router();
  const secure = config.session.cookieSecure;

  const limiterOptions = {
    windowMs: config.authRateLimit.windowMs,
    limit: config.authRateLimit.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(Errors.tooManyRequests()),
  } satisfies Parameters<typeof rateLimit>[0];
  // Login counts only failures, so legitimate users aren't locked out by their own logins.
  const loginLimiter = rateLimit({ ...limiterOptions, skipSuccessfulRequests: true });
  const registerLimiter = rateLimit(limiterOptions);

  router.post('/register', registerLimiter, async (req, res) => {
    const input = registerSchema.parse(req.body);
    const { user, session } = await authService.register(input);
    setSessionCookie(res, session, secure);
    res.status(201).json({ user });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const { user, session } = await authService.login(input);
    setSessionCookie(res, session, secure);
    res.json({ user });
  });

  // Idempotent: always clears the cookie, even if the session is already gone.
  router.post('/logout', (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string') authService.logout(token);
    clearSessionCookie(res, secure);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
