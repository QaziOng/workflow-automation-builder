import { httpError } from "../utils/http-error.js";

export function validateBody(schema, { allowEmpty = false } = {}) {
  return (req, res, next) => {
    const hasBody =
      req.headers["transfer-encoding"] !== undefined ||
      Number(req.headers["content-length"] || 0) > 0;
    if (allowEmpty && hasBody && !req.is("application/json")) {
      return next(
        httpError(
          400,
          "INVALID_REQUEST_CONTENT_TYPE",
          "Request body must be JSON",
        ),
      );
    }

    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      return next(result.error);
    }

    req.validatedBody = result.data;
    return next();
  };
}
