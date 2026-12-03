const { ApiError } = require('../utils/errors');

// validate({ body, query, params }) with Zod schemas.
function validate(schemas = {}) {
  return (req, res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
      if (schemas.query) req.query = schemas.query.parse(req.query ?? {});
      if (schemas.params) req.params = schemas.params.parse(req.params ?? {});
      return next();
    } catch (err) {
      if (err && err.name === 'ZodError') {
        const details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
        return next(new ApiError(400, 'VALIDATION_ERROR', 'Please check the submitted fields', details));
      }
      return next(err);
    }
  };
}

module.exports = { validate };
