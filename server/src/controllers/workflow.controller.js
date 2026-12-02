import Workflow from "../models/workflow.model.js";
import { httpError } from "../utils/http-error.js";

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
  });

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
  );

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

  return res.status(204).end();
}
