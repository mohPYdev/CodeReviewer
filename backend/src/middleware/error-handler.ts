import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError, z } from 'zod';
import { AppError, Errors } from '../lib/errors.ts';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(Errors.notFound('Route not found'));
};

/** Maps errors to a consistent JSON shape: { error: { code, message, details? } }. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError;

  if (err instanceof AppError) {
    appError = err;
  } else if (err instanceof ZodError) {
    appError = Errors.badRequest('Validation failed', z.flattenError(err).fieldErrors);
  } else if (err?.type === 'entity.parse.failed') {
    appError = Errors.badRequest('Malformed JSON body');
  } else {
    req.log.error({ err }, 'Unhandled error');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    return;
  }

  // The request logger records 4xx responses once, tagged with this code.
  res.locals.errorCode = appError.code;
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details === undefined ? {} : { details: appError.details }),
    },
  });
};
