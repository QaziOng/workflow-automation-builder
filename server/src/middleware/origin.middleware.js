import { getClientOrigin } from "../config/environment.js";

const stateChangingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function originProtection(req, res, next) {
  const origin = req.get("origin");

  if (
    stateChangingMethods.has(req.method) &&
    origin &&
    origin !== getClientOrigin()
  ) {
    return res.status(403).json({
      error: {
        code: "ORIGIN_NOT_ALLOWED",
        message: "Request origin is not allowed",
      },
    });
  }

  return next();
}
