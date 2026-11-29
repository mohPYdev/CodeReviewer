import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { User } from '../api/auth.ts';

export const TEST_USER: User = {
  id: 1,
  email: 'alice@example.com',
  displayName: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};

export function apiError(status: number, code: string, message: string, details?: unknown) {
  return HttpResponse.json(
    { error: { code, message, ...(details ? { details } : {}) } },
    { status, headers: { 'x-request-id': 'test-request-id' } },
  );
}

/** Default: nobody is signed in. Tests override handlers per scenario. */
export const server = setupServer(
  http.get('/api/auth/me', () => apiError(401, 'UNAUTHORIZED', 'Authentication required')),
);

/** Makes the session endpoint report a signed-in user. */
export function signIn(user: User = TEST_USER): void {
  server.use(http.get('/api/auth/me', () => HttpResponse.json({ user })));
}
