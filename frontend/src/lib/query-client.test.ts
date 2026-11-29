import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client.ts';
import { TEST_USER } from '../test/server.ts';
import { SESSION_QUERY_KEY, createQueryClient } from './query-client.ts';

describe('createQueryClient', () => {
  it('clears the session when any data query gets a 401 (expired session)', async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(SESSION_QUERY_KEY, TEST_USER);

    await client
      .fetchQuery({
        queryKey: ['snippets'],
        queryFn: () => Promise.reject(new ApiError(401, 'UNAUTHORIZED', 'Authentication required')),
      })
      .catch(() => {});

    expect(client.getQueryData(SESSION_QUERY_KEY)).toBeNull();
  });

  it('keeps the session for other errors', async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(SESSION_QUERY_KEY, TEST_USER);

    await client
      .fetchQuery({
        queryKey: ['snippets'],
        queryFn: () => Promise.reject(new ApiError(500, 'INTERNAL_ERROR', 'Boom')),
      })
      .catch(() => {});

    expect(client.getQueryData(SESSION_QUERY_KEY)).toEqual(TEST_USER);
  });

  it('does not retry client errors but retries server errors', async () => {
    const client = createQueryClient();
    const retry = client.getDefaultOptions().queries?.retry as (n: number, e: unknown) => boolean;
    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'x'))).toBe(false);
    expect(retry(0, new ApiError(503, 'HTTP_ERROR', 'x'))).toBe(true);
    expect(retry(2, new ApiError(503, 'HTTP_ERROR', 'x'))).toBe(false);
  });
});
