import { Router } from "express";

import {
  createWorkflow,
  deleteWorkflow,
  getWorkflow,
  listWorkflows,
  updateWorkflow,
} from "../controllers/workflow.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import {
  createWorkflowSchema,
  updateWorkflowSchema,
} from "../schemas/workflow.schemas.js";

const router = Router();

router.use(requireAuth);
router.post("/", validateBody(createWorkflowSchema), createWorkflow);
router.get("/", listWorkflows);
router.get("/:id", getWorkflow);
router.patch("/:id", validateBody(updateWorkflowSchema), updateWorkflow);
router.delete("/:id", deleteWorkflow);

export default router;
