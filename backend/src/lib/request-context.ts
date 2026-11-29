import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';

export type RequestContext = { reqId: string; userId?: number };

const storage = new AsyncLocalStorage<RequestContext>();

/** The current request's context, if any. Used by the logger to tag every line. */
export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Runs the rest of the request inside a context keyed by the request id. */
export const requestContextMiddleware: RequestHandler = (req, _res, next) => {
  storage.run({ reqId: String(req.id) }, next);
};
