import { createHash, timingSafeEqual } from "node:crypto";

import Company from "../models/company.model.js";
import Execution from "../models/execution.model.js";
import Workflow from "../models/workflow.model.js";
import { executeWorkflow } from "../services/execution.service.js";
import { validateWorkflowGraph } from "../services/graph-validation.service.js";
import { httpError } from "../utils/http-error.js";

const bearerCredentialPattern = /^Bearer ([A-Za-z0-9_-]{43})$/;
const credentialHashPattern = /^[a-f\d]{64}$/;

function webhookNotFound() {
  return httpError(404, "WEBHOOK_NOT_FOUND", "Workflow not found");
}

export async function receiveWebhook(req, res) {
  if (!/^[a-f\d]{24}$/i.test(req.params.workflowId)) {
    throw webhookNotFound();
  }

  const authorization = req.get("authorization") || "";
  const credentialMatch = bearerCredentialPattern.exec(authorization);
  if (!credentialMatch) {
    throw webhookNotFound();
  }

  const credentialHash = createHash("sha256")
    .update(credentialMatch[1])
    .digest("hex");
  const workflow = await Workflow.findOne({
    _id: req.params.workflowId,
    active: true,
  }).select("+webhookTokenHash");
  if (
    !workflow ||
    !credentialHashPattern.test(workflow.webhookTokenHash || "") ||
    !timingSafeEqual(
      Buffer.from(credentialHash, "hex"),
      Buffer.from(workflow.webhookTokenHash, "hex"),
    )
  ) {
    throw webhookNotFound();
  }
  if (
    workflow.companyId &&
    !(await Company.exists({ _id: workflow.companyId, status: "active" }))
  ) {
    throw webhookNotFound();
  }

  if (!req.is("application/json")) {
    throw httpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Request body must be JSON",
    );
  }

  const triggerInput = req.body ?? {};
  if (
    triggerInput === null ||
    typeof triggerInput !== "object" ||
    Array.isArray(triggerInput)
  ) {
    throw httpError(
      400,
      "INVALID_WEBHOOK_BODY",
      "Request body must be a JSON object",
    );
  }

  let graph;
  try {
    graph = validateWorkflowGraph(workflow);
  } catch (error) {
    if (error.statusCode !== 400) {
      throw error;
    }
    throw httpError(
      400,
      "INVALID_WEBHOOK_CONFIGURATION",
      "Workflow does not have a valid webhook trigger configuration",
    );
  }
  if (graph.triggerType !== "webhook") {
    throw httpError(
      400,
      "INVALID_WEBHOOK_CONFIGURATION",
      "Workflow does not have a valid webhook trigger configuration",
    );
  }

  const execution = new Execution({
    workflowId: workflow._id,
    ownerId: workflow.ownerId,
    companyId: workflow.companyId || null,
    triggerType: "webhook",
    snapshot: {
      name: workflow.name,
      nodes: workflow.nodes,
      edges: workflow.edges,
    },
  });
  const { warnings } = await executeWorkflow({
    workflow,
    execution,
    triggerInput,
    triggerType: "webhook",
  });

  return res.status(200).json({
    data: {
      executionId: execution._id,
      workflowId: execution.workflowId,
      triggerType: execution.triggerType,
      status: execution.status,
      result: execution.result,
      error: execution.error,
      nodeLogs: execution.nodeLogs,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      durationMs: execution.durationMs,
      warnings,
    },
  });
}
