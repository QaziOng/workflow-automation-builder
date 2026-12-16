import { createHash, randomBytes } from "node:crypto";

import Workflow from "../models/workflow.model.js";
import Execution from "../models/execution.model.js";
import Schedule from "../models/schedule.model.js";
import { executeWorkflow } from "../services/execution.service.js";
import {
  findAccessibleWorkflow,
  getWorkflowAccess,
  listAccessibleWorkflows,
  validateCompanyWorkflowAssignment,
  workflowWithPermissions,
} from "../services/workflow-access.service.js";
import { httpError } from "../utils/http-error.js";

const validWebhookTokenHash = /^[a-f\d]{64}(?![\s\S])/i;

function workflowNotFound() {
  return httpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
}

export async function createWorkflow(req, res) {
  const { companyId, teamId, assignedUserIds = [] } = req.validatedBody;
  if (companyId) {
    await validateCompanyWorkflowAssignment(req.user._id, {
      companyId,
      teamId,
      assignedUserIds,
    });
  }
  const workflow = await Workflow.create({
    ...req.validatedBody,
    ownerId: req.user._id,
    nodes: [],
    edges: [],
    active: false,
  });

  const access = await getWorkflowAccess(workflow, req.user._id);
  return res.status(201).json({
    data: workflowWithPermissions(workflow, access),
  });
}

export async function listWorkflows(req, res) {
  const companyId = req.query.companyId;
  if (companyId && !/^[a-f\d]{24}$/i.test(companyId)) {
    throw httpError(404, "COMPANY_NOT_FOUND", "Company not found");
  }
  const workflows = await listAccessibleWorkflows(req.user._id, companyId);
  const data = await Promise.all(
    workflows.map(async (workflow) =>
      workflowWithPermissions(
        workflow,
        await getWorkflowAccess(workflow, req.user._id),
      ),
    ),
  );
  return res.status(200).json({ data });
}

export async function getWorkflow(req, res) {
  const { workflow, access } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
  );
  return res.status(200).json({
    data: workflowWithPermissions(workflow, access),
  });
}

export async function updateWorkflow(req, res) {
  const { workflow: current } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
    { manage: true },
  );
  if (
    current.companyId &&
    (Object.hasOwn(req.validatedBody, "teamId") ||
      Object.hasOwn(req.validatedBody, "assignedUserIds"))
  ) {
    await validateCompanyWorkflowAssignment(req.user._id, {
      companyId: current.companyId.toString(),
      teamId: Object.hasOwn(req.validatedBody, "teamId")
        ? req.validatedBody.teamId
        : current.teamId?.toString(),
      assignedUserIds: Object.hasOwn(req.validatedBody, "assignedUserIds")
        ? req.validatedBody.assignedUserIds
        : current.assignedUserIds.map((id) => id.toString()),
    });
  }
  const workflow = await Workflow.findOneAndUpdate(
    { _id: current._id },
    { $set: req.validatedBody },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");
  const access = await getWorkflowAccess(workflow, req.user._id);
  return res.status(200).json({
    data: workflowWithPermissions(workflow, access),
  });
}

export async function deleteWorkflow(req, res) {
  const { workflow } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
    { manage: true },
  );
  const deleted = await Workflow.findOneAndDelete({ _id: workflow._id });
  if (!deleted) {
    throw workflowNotFound();
  }
  await Schedule.updateMany(
    { workflowId: workflow._id },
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
  const { workflow: current } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
    { manage: true },
  );
  const { active } = req.validatedBody;
  const ownerFilter = { _id: current._id };
  const filter = active
    ? { ...ownerFilter, webhookTokenHash: validWebhookTokenHash }
    : ownerFilter;

  const workflow = await Workflow.findOneAndUpdate(
    filter,
    { $set: { active } },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");
  if (!workflow) {
    if (active) {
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
  const { workflow: current } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
    { manage: true },
  );

  const credential = randomBytes(32).toString("base64url");
  const webhookTokenHash = createHash("sha256")
    .update(credential)
    .digest("hex");
  const workflow = await Workflow.findOneAndUpdate(
    { _id: current._id },
    { $set: { webhookTokenHash } },
    { returnDocument: "after", runValidators: true },
  ).select("+webhookTokenHash");

  if (!workflow) {
    throw workflowNotFound();
  }

  return res.status(200).json({ data: { credential } });
}

export async function revokeWebhookCredential(req, res) {
  const { workflow: current } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
    { manage: true },
  );

  const workflow = await Workflow.findOneAndUpdate(
    { _id: current._id },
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
  const { workflow, access } = await findAccessibleWorkflow(
    req.params.id,
    req.user._id,
  );
  if (!access.canExecute) {
    throw httpError(409, "COMPANY_SUSPENDED", "This company cannot start new executions");
  }

  const execution = new Execution({
    workflowId: workflow._id,
    ownerId: workflow.ownerId,
    companyId: workflow.companyId,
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
  const { workflow } = await findAccessibleWorkflow(req.params.id, req.user._id);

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

  const filter = { workflowId: workflow._id };
  const [executions, total] = await Promise.all([
    Execution.find(filter)
      .sort({ startedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select(
        "workflowId companyId triggerType status scheduleId occurrenceId scheduledFor scheduleTimezone startedAt completedAt durationMs snapshot.name",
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
