import Execution from "../models/execution.model.js";
import { httpError } from "../utils/http-error.js";

function validateExecutionId(id) {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
  }
}

export async function getExecution(req, res) {
  validateExecutionId(req.params.executionId);

  const execution = await Execution.findOne({
    _id: req.params.executionId,
    ownerId: req.user._id,
  })
    .select(
      "workflowId triggerType status scheduleId occurrenceId scheduledFor scheduleTimezone scheduleVersion input result error nodeLogs snapshot startedAt completedAt durationMs",
    )
    .lean();

  if (!execution) {
    throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
  }

  return res.status(200).json({ data: execution });
}

export async function getExecutionLogs(req, res) {
  validateExecutionId(req.params.executionId);

  const execution = await Execution.findOne({
    _id: req.params.executionId,
    ownerId: req.user._id,
  })
    .select("nodeLogs")
    .lean();

  if (!execution) {
    throw httpError(404, "EXECUTION_NOT_FOUND", "Execution not found");
  }

  return res.status(200).json({ data: { nodeLogs: execution.nodeLogs || [] } });
}
