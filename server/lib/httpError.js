export class HttpError extends Error {
  constructor(status, message, code = 'ERROR', details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  static badRequest(msg, details) { return new HttpError(400, msg, 'BAD_REQUEST', details); }
  static notFound(msg = 'Not found') { return new HttpError(404, msg, 'NOT_FOUND'); }
  static conflict(msg) { return new HttpError(409, msg, 'CONFLICT'); }
  static upstream(msg = 'Weather provider unavailable') { return new HttpError(502, msg, 'UPSTREAM_ERROR'); }
}

/** Wrap async route handlers so rejected promises reach the error middleware. */
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
