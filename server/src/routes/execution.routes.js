import { Router } from "express";

import {
  getExecution,
  getExecutionLogs,
} from "../controllers/execution.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = Router();

router.use(requireAuth);
router.get("/:executionId", getExecution);
router.get("/:executionId/logs", getExecutionLogs);

export default router;
