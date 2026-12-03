class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, code = 'BAD_REQUEST', details) => new ApiError(400, code, message, details);
const unauthorized = (message = 'Authentication required') => new ApiError(401, 'UNAUTHORIZED', message);
const forbidden = (message = 'Forbidden') => new ApiError(403, 'FORBIDDEN', message);
const notFound = (message = 'Resource not found') => new ApiError(404, 'NOT_FOUND', message);
const conflict = (message, code = 'CONFLICT') => new ApiError(409, code, message);

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function sendSuccess(res, status, data, message) {
  const body = { success: true, data };
  if (message) body.message = message;
  return res.status(status).json(body);
}

module.exports = { ApiError, badRequest, unauthorized, forbidden, notFound, conflict, asyncHandler, sendSuccess };
