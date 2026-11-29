import { logger } from '../lib/logger.ts';

export type FieldErrors = Record<string, string[] | undefined>;

/** Mirrors the backend error shape: { error: { code, message, details? } }. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: FieldErrors;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: FieldErrors,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export const NETWORK_ERROR_MESSAGE =
  'Could not reach the server. Check your connection and try again.';

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal };

/** JSON request to the backend (same origin; the session cookie is sent automatically). */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;
  const url = new URL(`/api${path}`, window.location.origin);

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    logger.error('Network request failed', { method, path, err });
    throw new ApiError(0, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE);
  }

  const requestId = res.headers.get('x-request-id') ?? undefined;
  if (res.status === 204) return undefined as T;

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: FieldErrors } })
      ?.error;
    const apiError = new ApiError(
      res.status,
      error?.code ?? 'HTTP_ERROR',
      error?.message ?? `Request failed with status ${res.status}`,
      error?.details,
      requestId,
    );
    const context = { method, path, status: res.status, code: apiError.code, requestId };
    if (res.status >= 500) logger.error('API request failed', context);
    else logger.debug('API request rejected', context);
    throw apiError;
  }
  return data as T;
}
