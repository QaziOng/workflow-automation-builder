import { Router } from "express";
import rateLimit from "express-rate-limit";

import {
  getCurrentUser,
  login,
  logout,
  register,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import { loginSchema, registerSchema } from "../schemas/auth.schemas.js";

const router = Router();
const createAuthLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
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

router.post(
  "/register",
  registrationLimiter,
  validateBody(registerSchema),
  register,
);
router.post("/login", loginLimiter, validateBody(loginSchema), login);
router.post("/logout", logout);
router.get("/me", requireAuth, getCurrentUser);

export default router;
