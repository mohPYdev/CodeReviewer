import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiError, server } from '../test/server.ts';
import { ApiError, NETWORK_ERROR_MESSAGE, apiRequest } from './client.ts';

describe('apiRequest', () => {
  it('sends JSON and returns the parsed body', async () => {
    let received: unknown;
    server.use(
      http.post('/api/echo', async ({ request }) => {
        received = { contentType: request.headers.get('content-type'), body: await request.json() };
        return HttpResponse.json({ ok: true });
      }),
    );
    await expect(apiRequest('/echo', { method: 'POST', body: { a: 1 } })).resolves.toEqual({ ok: true });
    expect(received).toEqual({ contentType: 'application/json', body: { a: 1 } });
  });

  it('returns undefined for 204 No Content', async () => {
    server.use(http.post('/api/empty', () => new HttpResponse(null, { status: 204 })));
    await expect(apiRequest('/empty', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('turns the backend error shape into an ApiError with details and request id', async () => {
    server.use(
      http.post('/api/fail', () =>
        apiError(400, 'BAD_REQUEST', 'Validation failed', { email: ['Invalid email'] }),
      ),
    );
    const error = await apiRequest('/fail', { method: 'POST', body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Validation failed',
      details: { email: ['Invalid email'] },
      requestId: 'test-request-id',
    });
  });

  it('handles error responses that are not JSON', async () => {
    server.use(http.get('/api/broken', () => new HttpResponse('Bad gateway', { status: 502 })));
    const error = await apiRequest('/broken').catch((e) => e);
    expect(error).toMatchObject({ status: 502, code: 'HTTP_ERROR' });
  });

  it('reports network failures with a friendly message', async () => {
    server.use(http.get('/api/down', () => HttpResponse.error()));
    const error = await apiRequest('/down').catch((e) => e);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', message: NETWORK_ERROR_MESSAGE });
  });
});
