import { Router } from "express";
import rateLimit from "express-rate-limit";

import { receiveWebhook } from "../controllers/webhook.controller.js";

const router = Router();

const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === "test" ? 100 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler(_req, res) {
    return res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many webhook requests. Try again later.",
      },
    });
  },
});

router.post("/:workflowId", webhookLimiter, receiveWebhook);

export default router;
