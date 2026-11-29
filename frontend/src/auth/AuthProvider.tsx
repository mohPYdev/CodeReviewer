import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, type ReactNode } from 'react';
import * as authApi from '../api/auth.ts';
import { logger } from '../lib/logger.ts';
import { SESSION_QUERY_KEY } from '../lib/query-client.ts';
import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context.ts';

/** Holds the session (from GET /api/auth/me) in the query cache and exposes auth actions. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: authApi.fetchCurrentUser,
    staleTime: Infinity,
  });

  const login = useCallback(
    async (input: authApi.LoginInput) => {
      const user = await authApi.login(input);
      queryClient.setQueryData(SESSION_QUERY_KEY, user);
      logger.info('Logged in', { userId: user.id });
      return user;
    },
    [queryClient],
  );

  const signup = useCallback(
    async (input: authApi.SignupInput) => {
      const user = await authApi.signup(input);
      queryClient.setQueryData(SESSION_QUERY_KEY, user);
      logger.info('Signed up', { userId: user.id });
      return user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      // Clear the session in place (the session observer stays attached; clear() would orphan
      // it), then drop every other cached query from the previous user.
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_QUERY_KEY[0] });
      logger.info('Logged out');
    }
  }, [queryClient]);

  const { refetch } = session;
  const retry = useCallback(() => void refetch(), [refetch]);

  let status: AuthStatus;
  if (session.isPending) status = 'loading';
  else if (session.isError) status = 'error';
  else status = session.data ? 'authenticated' : 'anonymous';

  const value = useMemo<AuthContextValue>(
    () => ({ user: session.data ?? null, status, login, signup, logout, retry }),
    [session.data, status, login, signup, logout, retry],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
