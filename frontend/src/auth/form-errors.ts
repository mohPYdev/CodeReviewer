import { ApiError, NETWORK_ERROR_MESSAGE } from '../api/client.ts';

/**
 * Splits a failed request into per-field messages (from the server's validation details)
 * and one form-level message for everything else.
 */
export function toFormErrors<F extends string>(
  error: unknown,
  fields: readonly F[],
): { fieldErrors: Partial<Record<F, string>>; formError?: string } {
  if (!(error instanceof ApiError)) {
    return { fieldErrors: {}, formError: 'Something went wrong. Please try again.' };
  }

  const fieldErrors: Partial<Record<F, string>> = {};
  for (const field of fields) {
    const message = error.details?.[field]?.[0];
    if (message) fieldErrors[field] = message;
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  if (error.status === 0) return { fieldErrors, formError: NETWORK_ERROR_MESSAGE };
  if (error.status >= 500) {
    return { fieldErrors, formError: 'The server had a problem. Please try again.' };
  }
  return { fieldErrors, formError: error.message };
}
