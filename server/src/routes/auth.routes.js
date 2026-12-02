import { Router } from "express";
import rateLimit from "express-rate-limit";

import {
  confirmEmailVerification,
  getCurrentUser,
  login,
  logout,
  resendLoginOtp,
  register,
  requestEmailVerification,
  resendEmailVerification,
  verifyLoginOtp,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import {
  loginSchema,
  registerSchema,
  resendLoginOtpSchema,
  verificationCodeSchema,
  verificationEmailSchema,
  verifyLoginOtpSchema,
} from "../schemas/auth.schemas.js";

const router = Router();
const createAuthLimiter = (limit = 10) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 100 : limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_req, res) {
      return res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many authentication attempts. Try again later.",
        },
      });
    },
  });
const registrationLimiter = createAuthLimiter();
const loginLimiter = createAuthLimiter();
const loginOtpLimiter = createAuthLimiter(30);
const verificationLimiter = createAuthLimiter();

router.post(
  "/register",
  registrationLimiter,
  validateBody(registerSchema),
  register,
);
router.post("/login", loginLimiter, validateBody(loginSchema), login);
router.post(
  "/verify-login-otp",
  loginOtpLimiter,
  validateBody(verifyLoginOtpSchema),
  verifyLoginOtp,
);
router.post(
  "/verify-login-otp/resend",
  loginOtpLimiter,
  validateBody(resendLoginOtpSchema),
  resendLoginOtp,
);
router.post("/logout", logout);
router.get("/me", requireAuth, getCurrentUser);
router.post(
  "/verify-email/request",
  requireAuth,
  verificationLimiter,
  validateBody(verificationEmailSchema),
  requestEmailVerification,
);
router.post(
  "/verify-email/resend",
  requireAuth,
  verificationLimiter,
  resendEmailVerification,
);
router.post(
  "/verify-email/confirm",
  requireAuth,
  verificationLimiter,
  validateBody(verificationCodeSchema),
  confirmEmailVerification,
);

export default router;
