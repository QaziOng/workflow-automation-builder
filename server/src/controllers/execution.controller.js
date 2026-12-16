import Execution from "../models/execution.model.js";
import Workflow from "../models/workflow.model.js";
import { getWorkflowAccess } from "../services/workflow-access.service.js";
import { httpError } from "../utils/http-error.js";

function validateExecutionId(id) {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
  }
}

export async function getExecution(req, res) {
  validateExecutionId(req.params.executionId);

  const execution = await findAccessibleExecution(req.params.executionId, req.user._id);
  const safeExecution = await Execution.findById(execution._id)
    .select(
      "workflowId companyId triggerType status scheduleId occurrenceId scheduledFor scheduleTimezone scheduleVersion input result error nodeLogs snapshot startedAt completedAt durationMs",
    )
    .lean();

  return res.status(200).json({ data: safeExecution });
}

export async function getExecutionLogs(req, res) {
  validateExecutionId(req.params.executionId);

  const execution = await findAccessibleExecution(req.params.executionId, req.user._id);
  const safeExecution = await Execution.findById(execution._id)
    .select("nodeLogs")
    .lean();

  return res.status(200).json({
    data: { nodeLogs: safeExecution.nodeLogs || [] },
  });
}

async function findAccessibleExecution(executionId, userId) {
  const execution = await Execution.findById(executionId);
  if (!execution) {
    throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
  }
  if (execution.ownerId.equals(userId) && !execution.companyId) {
    return execution;
  }
  if (execution.companyId) {
    const workflow = await Workflow.findById(execution.workflowId);
    if (workflow?.companyId?.equals(execution.companyId)) {
      const access = await getWorkflowAccess(workflow, userId);
      if (access.canRead) {
        return execution;
      }
    }
  }
  throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
}
