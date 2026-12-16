import jwt from "jsonwebtoken";

import User from "../models/user.model.js";
import { httpError } from "../utils/http-error.js";

export async function requireAuth(req, res, next) {
  const token = req.cookies?.authToken;

  if (!token) {
    return next(
      httpError(401, "UNAUTHENTICATED", "Authentication is required"),
    );
  }

  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    return next(
      httpError(
        500,
        "SERVER_MISCONFIGURED",
        "Authentication is not configured",
      ),
    );
  }

  try {
    const payload = jwt.verify(token, secret);
    if (typeof payload !== "object" || typeof payload.sub !== "string") {
      return next(
        httpError(401, "INVALID_TOKEN", "Authentication token is invalid"),
      );
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      return next(
        httpError(401, "INVALID_TOKEN", "Authentication token is invalid"),
      );
    }
    if (
      payload.ver !== user.authVersion &&
      (payload.ver !== undefined || user.authVersion !== 0)
    ) {
      return next(
        httpError(401, "INVALID_TOKEN", "Authentication token is invalid"),
      );
    }

    req.user = user;
    return next();
  } catch (error) {
    if (
      error instanceof jwt.JsonWebTokenError ||
      error instanceof jwt.TokenExpiredError
    ) {
      return next(
        httpError(
          401,
          "INVALID_TOKEN",
          "Authentication token is invalid or expired",
        ),
      );
    }
    return next(error);
  }
}

export function requireSuperAdmin(req, res, next) {
  if (
    req.user?.role !== "super_admin" ||
    req.user.isEmailVerified !== true
  ) {
    return next(
      httpError(403, "FORBIDDEN", "Super Admin access is required"),
    );
  }

  return next();
}

export function optionalAuth(req, res, next) {
  if (!req.cookies?.authToken) {
    return next();
  }
  return requireAuth(req, res, next);
}
