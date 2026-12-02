import { ZodError } from "zod";

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: error.issues.map(({ path, message }) => ({
          path: path.join("."),
          message,
        })),
      },
    });
  }

  if (error.code === 11000) {
    return res.status(409).json({
      error: {
        code: "CONFLICT",
        message: "A resource with that value already exists",
      },
    });
  }

  const statusCode = Number.isInteger(error.statusCode)
    ? error.statusCode
    : Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status < 500
      ? error.status
      : 500;
  const message = statusCode >= 500 ? "Internal server error" : error.message;

  if (statusCode >= 500) {
    console.error("Unhandled request error:", error.name);
  }

  return res.status(statusCode).json({
    error: {
      code:
        statusCode >= 500
          ? "INTERNAL_SERVER_ERROR"
          : error.code || "REQUEST_ERROR",
      message,
    },
  });
}
