import { Router } from "express";

import {
  createWorkflow,
  createOrRotateWebhookCredential,
  deleteWorkflow,
  executeWorkflowManually,
  getWorkflow,
  listWorkflows,
  revokeWebhookCredential,
  setWorkflowActivation,
  updateWorkflow,
} from "../controllers/workflow.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import {
  createWorkflowSchema,
  emptyWorkflowRequestSchema,
  manualExecutionSchema,
  updateWorkflowSchema,
  workflowActivationSchema,
} from "../schemas/workflow.schemas.js";

const router = Router();

router.use(requireAuth);
router.post("/", validateBody(createWorkflowSchema), createWorkflow);
router.get("/", listWorkflows);
router.get("/:id", getWorkflow);
router.patch("/:id", validateBody(updateWorkflowSchema), updateWorkflow);
router.patch(
  "/:id/activation",
  validateBody(workflowActivationSchema),
  setWorkflowActivation,
);
router.post(
  "/:id/webhook",
  validateBody(emptyWorkflowRequestSchema, { allowEmpty: true }),
  createOrRotateWebhookCredential,
);
router.delete(
  "/:id/webhook",
  validateBody(emptyWorkflowRequestSchema, { allowEmpty: true }),
  revokeWebhookCredential,
);
router.delete("/:id", deleteWorkflow);
router.post(
  "/:id/execute",
  validateBody(manualExecutionSchema, { allowEmpty: true }),
  executeWorkflowManually,
);

export default router;
