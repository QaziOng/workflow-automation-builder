import { createHash, randomBytes } from "node:crypto";

import Workflow from "../models/workflow.model.js";
import Execution from "../models/execution.model.js";
import Schedule from "../models/schedule.model.js";
import { executeWorkflow } from "../services/execution.service.js";
import { httpError } from "../utils/http-error.js";

const validWebhookTokenHash = /^[a-f\d]{64}(?![\s\S])/i;

function validateWorkflowId(id) {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw httpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  }
}

function workflowNotFound() {
  return httpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
}

export async function createWorkflow(req, res) {
  const workflow = await Workflow.create({
    ...req.validatedBody,
    ownerId: req.user._id,
    nodes: [],
    edges: [],
    active: false,
  });

  return res.status(201).json({ data: workflow });
}

export async function listWorkflows(req, res) {
  const workflows = await Workflow.find({ ownerId: req.user._id }).sort({
    updatedAt: -1,
  });
  return res.status(200).json({ data: workflows });
}

export async function getWorkflow(req, res) {
  validateWorkflowId(req.params.id);

  const workflow = await Workflow.findOne({
    _id: req.params.id,
    ownerId: req.user._id,
  }).select("+webhookTokenHash");

  if (!workflow) {
    throw workflowNotFound();
  }

  return res.status(200).json({ data: workflow });
}

export async function updateWorkflow(req, res) {
  validateWorkflowId(req.params.id);

  const workflow = await Workflow.findOneAndUpdate(
    { _id: req.params.id, ownerId: req.user._id },
    { $set: req.validatedBody },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");

  if (!workflow) {
    throw workflowNotFound();
  }

  return res.status(200).json({ data: workflow });
}

export async function deleteWorkflow(req, res) {
  validateWorkflowId(req.params.id);

  const workflow = await Workflow.findOneAndDelete({
    _id: req.params.id,
    ownerId: req.user._id,
  });

  if (!workflow) {
    throw workflowNotFound();
  }
  await Schedule.updateMany(
    { workflowId: workflow._id, ownerId: req.user._id },
    {
      $set: {
        status: "cancelled",
        active: false,
        pauseReason: "Workflow deleted",
      },
    },
  );

  return res.status(204).end();
}

export async function setWorkflowActivation(req, res) {
  validateWorkflowId(req.params.id);
  const { active } = req.validatedBody;
  const ownerFilter = { _id: req.params.id, ownerId: req.user._id };
  const filter = active
    ? { ...ownerFilter, webhookTokenHash: validWebhookTokenHash }
    : ownerFilter;

  const workflow = await Workflow.findOneAndUpdate(
    filter,
    { $set: { active } },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");
  if (!workflow) {
    if (active && (await Workflow.exists(ownerFilter))) {
      throw httpError(
        409,
        "WEBHOOK_CREDENTIAL_REQUIRED",
        "Generate a webhook credential before activating this workflow",
      );
    }
    throw workflowNotFound();
  }

  return res.status(200).json({ data: workflow });
}

export async function createOrRotateWebhookCredential(req, res) {
  validateWorkflowId(req.params.id);

  const credential = randomBytes(32).toString("base64url");
  const webhookTokenHash = createHash("sha256")
    .update(credential)
    .digest("hex");
  const workflow = await Workflow.findOneAndUpdate(
    { _id: req.params.id, ownerId: req.user._id },
    { $set: { webhookTokenHash } },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");

  if (!workflow) {
    throw workflowNotFound();
  }

  return res.status(200).json({ data: { credential } });
}

export async function revokeWebhookCredential(req, res) {
  validateWorkflowId(req.params.id);

  const workflow = await Workflow.findOneAndUpdate(
    { _id: req.params.id, ownerId: req.user._id },
    {
      $set: { active: false },
      $unset: { webhookTokenHash: 1 },
    },
    { returnDocument: "after", runValidators: true },
  );
  if (!workflow) {
    throw workflowNotFound();
  }

  return res.status(204).end();
}

export async function executeWorkflowManually(req, res) {
  validateWorkflowId(req.params.id);

  const workflow = await Workflow.findOne({
    _id: req.params.id,
    ownerId: req.user._id,
  });
  if (!workflow) {
    throw workflowNotFound();
  }

  const execution = new Execution({
    workflowId: workflow._id,
    ownerId: req.user._id,
    triggerType: "manual",
    snapshot: {
      name: workflow.name,
      nodes: workflow.nodes,
      edges: workflow.edges,
    },
  });
  const { warnings } = await executeWorkflow({
    workflow,
    execution,
    triggerInput: req.validatedBody,
    triggerType: "manual",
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

export async function listWorkflowExecutions(req, res) {
  validateWorkflowId(req.params.id);

  const workflowExists = await Workflow.exists({
    _id: req.params.id,
    ownerId: req.user._id,
  });
  if (!workflowExists) {
    throw workflowNotFound();
  }

  const page = Number.parseInt(req.query.page || "1", 10);
  const limit = Number.parseInt(req.query.limit || "20", 10);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw httpError(
      400,
      "INVALID_PAGINATION",
      "Pagination requires page >= 1 and limit between 1 and 100",
    );
  }

  const filter = { workflowId: req.params.id, ownerId: req.user._id };
  const [executions, total] = await Promise.all([
    Execution.find(filter)
      .sort({ startedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select(
        "workflowId triggerType status scheduleId occurrenceId scheduledFor scheduleTimezone startedAt completedAt durationMs snapshot.name",
      )
      .lean(),
    Execution.countDocuments(filter),
  ]);

  return res.status(200).json({
    data: {
      executions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
      },
    },
  });
}
