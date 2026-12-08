import { Router } from "express";

import {
  createWorkflow,
  createOrRotateWebhookCredential,
  deleteWorkflow,
  executeWorkflowManually,
  getWorkflow,
  listWorkflows,
  listWorkflowExecutions,
  revokeWebhookCredential,
  setWorkflowActivation,
  updateWorkflow,
} from "../controllers/workflow.controller.js";
import {
  createSchedule,
  cancelSchedule,
  deleteSchedule,
  getSchedule,
  listSchedules,
  pauseSchedule,
  resumeSchedule,
  setScheduleActivation,
  updateSchedule,
} from "../controllers/schedule.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import {
  createWorkflowSchema,
  emptyWorkflowRequestSchema,
  manualExecutionSchema,
  createScheduleSchema,
  scheduleActivationSchema,
  updateScheduleSchema,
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
router.post(
  "/:id/schedules",
  validateBody(createScheduleSchema),
  createSchedule,
);
router.get("/:id/schedules", listSchedules);
router.get("/:id/executions", listWorkflowExecutions);
router.get("/:id/schedules/:scheduleId", getSchedule);
router.patch(
  "/:id/schedules/:scheduleId",
  validateBody(updateScheduleSchema),
  updateSchedule,
);
router.patch(
  "/:id/schedules/:scheduleId/activation",
  validateBody(scheduleActivationSchema),
  setScheduleActivation,
);
router.post("/:id/schedules/:scheduleId/pause", pauseSchedule);
router.post("/:id/schedules/:scheduleId/resume", resumeSchedule);
router.post("/:id/schedules/:scheduleId/cancel", cancelSchedule);
router.delete("/:id/schedules/:scheduleId", deleteSchedule);
router.delete("/:id", deleteWorkflow);
router.post(
  "/:id/execute",
  validateBody(manualExecutionSchema, { allowEmpty: true }),
  executeWorkflowManually,
);

export default router;
