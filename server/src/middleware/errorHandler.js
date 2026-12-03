const env = require('../config/env');
const { ApiError } = require('../utils/errors');

function notFoundHandler(req, res, next) {
  next(new ApiError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

// Centralized error handler. Never leaks stack traces in production.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  let status = err.status || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'Internal server error';
  let details = err.details;

  if (err.name === 'CastError') {
    status = 400; code = 'VALIDATION_ERROR'; message = 'Invalid identifier format';
  }
  if (err.code === 11000) {
    status = 409; code = 'DUPLICATE'; message = 'A record with these unique fields already exists';
    details = err.keyValue;
  }
  if (err.name === 'ValidationError') {
    status = 400; code = 'VALIDATION_ERROR';
    details = Object.values(err.errors || {}).map((e) => ({ path: e.path, message: e.message }));
  }
  if (status >= 500) {
    console.error('[error]', err);
    if (env.nodeEnv === 'production') message = 'Internal server error';
  }
  const body = { success: false, error: { code, message } };
  if (details) body.error.details = details;
  if (env.nodeEnv !== 'production' && status >= 500 && err.stack) body.error.stack = err.stack;
  return res.status(status).json(body);
}

module.exports = { notFoundHandler, errorHandler };
