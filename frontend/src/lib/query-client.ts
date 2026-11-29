import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client.ts';

export const SESSION_QUERY_KEY = ['auth', 'session'] as const;

/** Client errors (4xx) won't succeed on retry; network and server errors might. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export function createQueryClient(options: { retry?: boolean } = {}): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // A 401 from any data query means the session expired: clear it so routing sends the
      // user to the login page.
      onError: (error, query) => {
        const isSessionQuery = query.queryKey[0] === SESSION_QUERY_KEY[0];
        if (error instanceof ApiError && error.status === 401 && !isSessionQuery) {
          client.setQueryData(SESSION_QUERY_KEY, null);
        }
      },
    }),
    defaultOptions: {
      queries: {
        retry: options.retry === false ? false : shouldRetry,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
  return client;
}
