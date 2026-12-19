import { HttpError } from '../lib/httpError.js';

export function apiNotFound(req, res, next) {
  next(HttpError.notFound(`No API route for ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') err = HttpError.badRequest('Malformed JSON body');
  const status = err instanceof HttpError ? err.status : (err.status || 500);
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({
    error: {
      code: err.code || 'INTERNAL_ERROR',
      message: status >= 500 && !(err instanceof HttpError) ? 'Internal server error' : err.message,
      ...(err.details ? { details: err.details } : {}),
    },
  });
}
