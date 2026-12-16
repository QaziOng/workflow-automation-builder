import mongoose from "mongoose";

import Company from "../models/company.model.js";
import CompanyMembership from "../models/company-membership.model.js";
import CompanyTeam from "../models/company-team.model.js";
import Workflow from "../models/workflow.model.js";
import { httpError } from "../utils/http-error.js";

function workflowNotFound() {
  return httpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
}

function canReadCompanyWorkflow(workflow, membership, userId) {
  if (membership.role === "company_admin") {
    return true;
  }
  if (membership.role === "team_lead") {
    return Boolean(
      membership.teamId &&
        workflow.teamId &&
        membership.teamId.equals(workflow.teamId),
    );
  }
  return Boolean(
    workflow.assignedUserIds.some((id) => id.equals(userId)) ||
      (membership.teamId &&
        workflow.teamId &&
        membership.teamId.equals(workflow.teamId)),
  );
}

export async function getWorkflowAccess(workflow, userId) {
  if (!workflow.companyId) {
    const isOwner = workflow.ownerId.equals(userId);
    return {
      canRead: isOwner,
      canManage: isOwner,
      canExecute: isOwner,
      membership: null,
      company: null,
    };
  }

  const [company, membership] = await Promise.all([
    Company.findById(workflow.companyId),
    CompanyMembership.findOne({
      companyId: workflow.companyId,
      userId,
    }),
  ]);
  if (!company || !membership) {
    return {
      canRead: false,
      canManage: false,
      canExecute: false,
      membership,
      company,
    };
  }

  const canRead = canReadCompanyWorkflow(workflow, membership, userId);
  const canManage =
    canRead &&
    company.status === "active" &&
    (membership.role === "company_admin" ||
      (membership.role === "team_lead" &&
        workflow.teamId &&
        membership.teamId?.equals(workflow.teamId)));
  return {
    canRead,
    canManage,
    canExecute: canRead && company.status === "active",
    membership,
    company,
  };
}

export async function findAccessibleWorkflow(id, userId, { manage = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw workflowNotFound();
  }
  const workflow = await Workflow.findById(id).select("+webhookTokenHash");
  if (!workflow) {
    throw workflowNotFound();
  }
  const access = await getWorkflowAccess(workflow, userId);
  if (!access.canRead || (manage && !access.canManage)) {
    throw workflowNotFound();
  }
  if (manage && access.company && access.company.status !== "active") {
    throw httpError(409, "COMPANY_SUSPENDED", "This company is suspended");
  }
  return { workflow, access };
}

export async function listAccessibleWorkflows(userId, companyId) {
  const memberships = await CompanyMembership.find({ userId }).lean();
  const visibleCompanyWorkflows = memberships.flatMap((membership) => {
    const base = { companyId: membership.companyId };
    if (companyId && !membership.companyId.equals(companyId)) {
      return [];
    }
    if (membership.role === "company_admin") {
      return [base];
    }
    if (membership.role === "team_lead") {
      return membership.teamId
        ? [{ ...base, teamId: membership.teamId }]
        : [];
    }
    const visible = [];
    if (membership.teamId) {
      visible.push({ ...base, teamId: membership.teamId });
    }
    visible.push({ ...base, assignedUserIds: userId });
    return visible;
  });

  const filters = companyId
    ? visibleCompanyWorkflows
    : [{ ownerId: userId, companyId: null }, ...visibleCompanyWorkflows];
  if (companyId && !filters.length) {
    return [];
  }
  return Workflow.find({ $or: filters }).sort({ updatedAt: -1 });
}

export async function validateCompanyWorkflowAssignment(
  userId,
  { companyId, teamId, assignedUserIds = [] },
) {
  if (!companyId) {
    if (teamId || assignedUserIds.length) {
      throw httpError(
        400,
        "INVALID_WORKFLOW_ASSIGNMENT",
        "Company team assignments require company ownership",
      );
    }
    return null;
  }

  const [company, membership] = await Promise.all([
    Company.findById(companyId),
    CompanyMembership.findOne({ companyId, userId }),
  ]);
  if (!company || company.status !== "active") {
    throw httpError(404, "COMPANY_NOT_FOUND", "Company not found");
  }
  if (!membership || membership.role === "worker") {
    throw httpError(403, "WORKFLOW_MANAGEMENT_REQUIRED", "Workflow management access is required");
  }

  if (teamId) {
    const team = await CompanyTeam.findOne({ _id: teamId, companyId });
    if (!team) {
      throw httpError(404, "TEAM_NOT_FOUND", "Team not found");
    }
    if (
      membership.role === "team_lead" &&
      !membership.teamId?.equals(team._id)
    ) {
      throw httpError(403, "WORKFLOW_MANAGEMENT_REQUIRED", "Workflow management access is required");
    }
  } else if (membership.role === "team_lead") {
    throw httpError(
      400,
      "TEAM_REQUIRED",
      "Team Leads must assign company workflows to their team",
    );
  }

  if (assignedUserIds.length) {
    const assigneeMemberships = await CompanyMembership.find({
      companyId,
      userId: { $in: assignedUserIds },
    }).select("userId teamId");
    if (assigneeMemberships.length !== assignedUserIds.length) {
      throw httpError(
        400,
        "INVALID_WORKFLOW_ASSIGNEES",
        "Every assignee must be a member of this company",
      );
    }
    if (
      teamId &&
      assigneeMemberships.some(
        (assignee) => !assignee.teamId?.equals(teamId),
      )
    ) {
      throw httpError(
        400,
        "INVALID_WORKFLOW_ASSIGNEES",
        "Every assignee must belong to the selected team",
      );
    }
    if (
      membership.role === "team_lead" &&
      assigneeMemberships.some(
        (assignee) => !assignee.teamId?.equals(membership.teamId),
      )
    ) {
      throw httpError(
        403,
        "WORKFLOW_MANAGEMENT_REQUIRED",
        "Workflow management access is required",
      );
    }
  }
  return { company, membership };
}

export function workflowWithPermissions(workflow, access) {
  const result = workflow.toObject();
  delete result.webhookTokenHash;
  return {
    ...result,
    permissions: {
      canManage: access.canManage,
      canExecute: access.canExecute,
    },
  };
}

