import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";

import { getClientOrigin } from "../config/environment.js";
import {
  issueAuthCookie,
  toPublicUser,
} from "./auth.controller.js";
import AuditLog from "../models/audit-log.model.js";
import Company from "../models/company.model.js";
import CompanyApplication from "../models/company-application.model.js";
import CompanyInvitation from "../models/company-invitation.model.js";
import CompanyMembership from "../models/company-membership.model.js";
import CompanyTeam from "../models/company-team.model.js";
import Execution from "../models/execution.model.js";
import Schedule from "../models/schedule.model.js";
import User from "../models/user.model.js";
import Workflow from "../models/workflow.model.js";
import { httpError } from "../utils/http-error.js";
import { recordAuditEvent } from "../services/audit-log.service.js";
import {
  sendCompanyApplicationDeniedEmail,
  sendCompanyInvitationEmail,
  sendCompanyMemberInvitationEmail,
} from "../services/mail.service.js";

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

function hashInvitationToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function getApplicationId(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw httpError(404, "COMPANY_APPLICATION_NOT_FOUND", "Application not found");
  }
  return id;
}

function toAdminApplication(application) {
  return {
    id: application.id,
    companyName: application.companyName,
    contactName: application.contactName,
    email: application.email,
    status: application.status,
    decisionAt: application.decisionAt,
    decisionNote: application.decisionNote,
    invitationExpiresAt: application.invitationExpiresAt,
    invitationSentAt: application.invitationSentAt,
    denialNotifiedAt: application.denialNotifiedAt,
    createdAt: application.createdAt,
  };
}

function getEmailError(error, action) {
  if (error.code === "SMTP_NOT_CONFIGURED") {
    return httpError(
      503,
      "SMTP_NOT_CONFIGURED",
      `Email delivery is unavailable; the ${action} was saved but not emailed`,
    );
  }
  return httpError(
    502,
    "EMAIL_DELIVERY_FAILED",
    `The ${action} was saved but could not be emailed`,
  );
}

export async function submitCompanyApplication(req, res) {
  const { companyName, contactName, email } = req.validatedBody;
  await CompanyApplication.create({
    companyName,
    contactName,
    email,
    activeEmail: email,
  });

  return res.status(201).json({
    data: { message: "Company registration request submitted for review" },
  });
}

export async function listCompanyApplications(_req, res) {
  const applications = await CompanyApplication.find()
    .sort({ createdAt: -1 })
    .limit(100);

  return res.status(200).json({
    data: applications.map(toAdminApplication),
  });
}

export async function approveCompanyApplication(req, res, next) {
  const application = await CompanyApplication.findById(
    getApplicationId(req.params.applicationId),
  );

  if (!application) {
    return next(
      httpError(404, "COMPANY_APPLICATION_NOT_FOUND", "Application not found"),
    );
  }
  if (application.status !== "pending" && application.status !== "approved") {
    return next(
      httpError(
        409,
        "APPLICATION_NOT_REVIEWABLE",
        "This application can no longer be approved",
      ),
    );
  }

  const token = randomBytes(32).toString("hex");
  const now = new Date();
  application.status = "approved";
  application.decisionBy = req.user._id;
  application.decisionAt = now;
  application.decisionNote = "";
  application.invitationTokenHash = hashInvitationToken(token);
  application.invitationExpiresAt = new Date(now.getTime() + invitationLifetimeMs);
  application.invitationSentAt = null;
  application.denialNotifiedAt = null;
  await application.save();
  await recordAuditEvent({
    actorUserId: req.user._id,
    action: "company.application.approved",
    targetType: "company_application",
    targetId: application._id,
  });

  const invitationUrl = new URL("/company-invitation", getClientOrigin());
  invitationUrl.searchParams.set("token", token);
  try {
    await sendCompanyInvitationEmail(
      application.email,
      invitationUrl.toString(),
    );
  } catch (error) {
    return next(getEmailError(error, "approval invitation"));
  }

  application.invitationSentAt = new Date();
  await application.save();
  return res.status(200).json({ data: toAdminApplication(application) });
}

export async function denyCompanyApplication(req, res, next) {
  const application = await CompanyApplication.findById(
    getApplicationId(req.params.applicationId),
  );

  if (!application) {
    return next(
      httpError(404, "COMPANY_APPLICATION_NOT_FOUND", "Application not found"),
    );
  }
  if (application.status !== "pending" && application.status !== "approved") {
    return next(
      httpError(
        409,
        "APPLICATION_NOT_REVIEWABLE",
        "This application can no longer be denied",
      ),
    );
  }

  application.status = "denied";
  application.activeEmail = undefined;
  application.decisionBy = req.user._id;
  application.decisionAt = new Date();
  application.decisionNote = req.validatedBody.reason;
  application.invitationTokenHash = undefined;
  application.invitationExpiresAt = null;
  application.invitationSentAt = null;
  application.denialNotifiedAt = null;
  await application.save();
  await recordAuditEvent({
    actorUserId: req.user._id,
    action: "company.application.denied",
    targetType: "company_application",
    targetId: application._id,
    reason: application.decisionNote,
  });

  try {
    await sendCompanyApplicationDeniedEmail(application.email);
  } catch (error) {
    return next(getEmailError(error, "denial notification"));
  }

  application.denialNotifiedAt = new Date();
  await application.save();
  await recordAuditEvent({
    actorUserId: req.user._id,
    action: "company.application.denial_notified",
    targetType: "company_application",
    targetId: application._id,
  });
  return res.status(200).json({ data: toAdminApplication(application) });
}

export async function notifyCompanyApplicationDenied(req, res, next) {
  const application = await CompanyApplication.findById(
    getApplicationId(req.params.applicationId),
  );
  if (!application || application.status !== "denied") {
    return next(
      httpError(404, "COMPANY_APPLICATION_NOT_FOUND", "Denied application not found"),
    );
  }

  try {
    await sendCompanyApplicationDeniedEmail(application.email);
  } catch (error) {
    return next(getEmailError(error, "denial notification"));
  }

  application.denialNotifiedAt = new Date();
  await application.save();
  return res.status(200).json({ data: toAdminApplication(application) });
}

export async function revokeCompanyInvitation(req, res, next) {
  const application = await CompanyApplication.findById(
    getApplicationId(req.params.applicationId),
  );
  if (!application || application.status !== "approved") {
    return next(
      httpError(404, "INVITATION_NOT_FOUND", "Active invitation not found"),
    );
  }

  application.status = "pending";
  application.activeEmail = application.email;
  application.invitationTokenHash = undefined;
  application.invitationExpiresAt = null;
  application.invitationSentAt = null;
  application.decisionBy = null;
  application.decisionAt = null;
  application.decisionNote = "";
  await application.save();
  await recordAuditEvent({
    actorUserId: req.user._id,
    action: "company.invitation.revoked",
    targetType: "company_application",
    targetId: application._id,
  });

  return res.status(200).json({ data: toAdminApplication(application) });
}

function escapeSearchTerm(search) {
  return search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function paginationData(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function listAdminUsers(req, res) {
  const { search, role, verified, page, limit } = req.validatedQuery;
  const filter = {};
  if (role) filter.role = role;
  if (verified) filter.isEmailVerified = verified === "true";
  if (search) {
    const searchRegex = new RegExp(escapeSearchTerm(search), "i");
    filter.$or = [{ name: searchRegex }, { email: searchRegex }];
  }
  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    User.find(filter)
      .select("name email role isEmailVerified createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  const userIds = users.map((user) => user._id);
  const memberships = await CompanyMembership.find({
    userId: { $in: userIds },
  })
    .populate("companyId", "name status")
    .populate("teamId", "name")
    .lean();
  const membershipsByUser = new Map();
  for (const membership of memberships) {
    const userId = membership.userId.toString();
    const userMemberships = membershipsByUser.get(userId) || [];
    if (membership.companyId) {
      userMemberships.push({
        company: {
          id: membership.companyId._id.toString(),
          name: membership.companyId.name,
          status: membership.companyId.status,
        },
        role: membership.role,
        team: membership.teamId
          ? {
              id: membership.teamId._id.toString(),
              name: membership.teamId.name,
            }
          : null,
      });
    }
    membershipsByUser.set(userId, userMemberships);
  }

  return res.status(200).json({
    data: {
      users: users.map((user) => ({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role || "user",
        isEmailVerified: user.isEmailVerified,
        createdAt: user.createdAt,
        companies: membershipsByUser.get(user._id.toString()) || [],
      })),
      pagination: paginationData(page, limit, total),
    },
  });
}

export async function listCompanies(req, res) {
  const { search, status, page, limit } = req.validatedQuery;
  const filter = {};
  if (status) filter.status = status;
  if (search) {
    filter.name = new RegExp(escapeSearchTerm(search), "i");
  }
  const skip = (page - 1) * limit;
  const [companies, total] = await Promise.all([
    Company.find(filter)
      .select("name status createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Company.countDocuments(filter),
  ]);
  const companyIds = companies.map((company) => company._id);
  const [membershipGroups, teamGroups, workflowGroups] = await Promise.all([
    CompanyMembership.aggregate([
      { $match: { companyId: { $in: companyIds } } },
      {
        $group: {
          _id: { companyId: "$companyId", role: "$role" },
          count: { $sum: 1 },
        },
      },
    ]),
    CompanyTeam.aggregate([
      { $match: { companyId: { $in: companyIds } } },
      { $group: { _id: "$companyId", count: { $sum: 1 } } },
    ]),
    Workflow.aggregate([
      { $match: { companyId: { $in: companyIds } } },
      { $group: { _id: "$companyId", count: { $sum: 1 } } },
    ]),
  ]);
  const memberCounts = new Map();
  const adminCounts = new Map();
  for (const group of membershipGroups) {
    const companyId = group._id.companyId.toString();
    memberCounts.set(companyId, (memberCounts.get(companyId) || 0) + group.count);
    if (group._id.role === "company_admin") {
      adminCounts.set(companyId, group.count);
    }
  }
  const teamCounts = new Map(
    teamGroups.map((group) => [group._id.toString(), group.count]),
  );
  const workflowCounts = new Map(
    workflowGroups.map((group) => [group._id.toString(), group.count]),
  );

  return res.status(200).json({
    data: {
      companies: companies.map((company) => {
        const id = company._id.toString();
        return {
          id,
          name: company.name,
          status: company.status,
          createdAt: company.createdAt,
          counts: {
            members: memberCounts.get(id) || 0,
            admins: adminCounts.get(id) || 0,
            teams: teamCounts.get(id) || 0,
            workflows: workflowCounts.get(id) || 0,
          },
        };
      }),
      pagination: paginationData(page, limit, total),
    },
  });
}

export async function getAdminCompanyDetails(req, res, next) {
  if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }
  const company = await Company.findById(req.params.companyId)
    .select("name status createdAt applicationId")
    .lean();
  if (!company) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }

  const [
    application,
    memberGroups,
    teams,
    teamMemberGroups,
    workflowCount,
    scheduleCount,
    executionCount,
  ] = await Promise.all([
    CompanyApplication.findById(company.applicationId)
      .select("companyName contactName email status createdAt")
      .lean(),
    CompanyMembership.aggregate([
      { $match: { companyId: company._id } },
      { $group: { _id: "$role", count: { $sum: 1 } } },
    ]),
    CompanyTeam.find({ companyId: company._id })
      .select("name createdAt")
      .sort({ name: 1 })
      .lean(),
    CompanyMembership.aggregate([
      {
        $match: {
          companyId: company._id,
          teamId: { $ne: null },
        },
      },
      { $group: { _id: "$teamId", count: { $sum: 1 } } },
    ]),
    Workflow.countDocuments({ companyId: company._id }),
    Schedule.countDocuments({ companyId: company._id }),
    Execution.countDocuments({ companyId: company._id }),
  ]);
  const memberCounts = new Map(
    memberGroups.map((group) => [group._id, group.count]),
  );
  const teamMemberCounts = new Map(
    teamMemberGroups.map((group) => [group._id.toString(), group.count]),
  );

  return res.status(200).json({
    data: {
      company: {
        id: company._id.toString(),
        name: company.name,
        status: company.status,
        createdAt: company.createdAt,
        application: application
          ? {
              companyName: application.companyName,
              contactName: application.contactName,
              email: application.email,
              submittedAt: application.createdAt,
            }
          : null,
        counts: {
          members: [...memberCounts.values()].reduce(
            (total, count) => total + count,
            0,
          ),
          admins: memberCounts.get("company_admin") || 0,
          teamLeads: memberCounts.get("team_lead") || 0,
          workers: memberCounts.get("worker") || 0,
          teams: teams.length,
          workflows: workflowCount,
          schedules: scheduleCount,
          executions: executionCount,
        },
        teams: teams.map((team) => ({
          id: team._id.toString(),
          name: team.name,
          memberCount: teamMemberCounts.get(team._id.toString()) || 0,
        })),
      },
    },
  });
}

export async function listAdminCompanyMembers(req, res, next) {
  if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }
  const companyExists = await Company.exists({ _id: req.params.companyId });
  if (!companyExists) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }

  const { page, limit, role } = req.validatedQuery;
  const filter = { companyId: req.params.companyId };
  if (role) filter.role = role;
  const skip = (page - 1) * limit;
  const [memberships, total] = await Promise.all([
    CompanyMembership.find(filter)
      .populate("userId", "name email role isEmailVerified createdAt")
      .populate("teamId", "name")
      .sort({ createdAt: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CompanyMembership.countDocuments(filter),
  ]);

  return res.status(200).json({
    data: {
      members: memberships
        .filter((membership) => membership.userId)
        .map((membership) => ({
          id: membership._id.toString(),
          user: {
            id: membership.userId._id.toString(),
            name: membership.userId.name,
            email: membership.userId.email,
            role: membership.userId.role || "user",
            isEmailVerified: membership.userId.isEmailVerified,
            createdAt: membership.userId.createdAt,
          },
          membershipRole: membership.role,
          team: membership.teamId
            ? {
                id: membership.teamId._id.toString(),
                name: membership.teamId.name,
              }
            : null,
          joinedAt: membership.createdAt,
        })),
      pagination: paginationData(page, limit, total),
    },
  });
}

export async function listAuditLog(_req, res) {
  const events = await AuditLog.find()
    .sort({ createdAt: -1 })
    .limit(100)
    .populate("actorUserId", "name email")
    .populate("companyId", "name");

  return res.status(200).json({
    data: events.map((event) => ({
      id: event.id,
      action: event.action,
      actor: event.actorUserId
        ? {
            id: event.actorUserId.id,
            name: event.actorUserId.name,
            email: event.actorUserId.email,
          }
        : null,
      company: event.companyId
        ? { id: event.companyId.id, name: event.companyId.name }
        : null,
      targetType: event.targetType,
      targetId: event.targetId,
      reason: event.reason,
      result: event.result,
      details: event.details,
      createdAt: event.createdAt,
    })),
  });
}

export async function setCompanyStatus(req, res, next) {
  if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }
  const previousCompany = await Company.findById(req.params.companyId);
  if (!previousCompany) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }
  const company = await Company.findOneAndUpdate(
    { _id: req.params.companyId },
    { $set: { status: req.validatedBody.status } },
    { returnDocument: "after", runValidators: true },
  );
  if (!company) {
    return next(httpError(404, "COMPANY_NOT_FOUND", "Company not found"));
  }

  if (company.status === "suspended") {
    await Schedule.updateMany(
      { companyId: company._id, status: "active" },
      {
        $set: {
          status: "paused",
          active: false,
          pauseReason: "Company suspended",
        },
      },
    );
  }
  if (previousCompany.status !== company.status) {
    await recordAuditEvent({
      actorUserId: req.user._id,
      companyId: company._id,
      action: "company.status.changed",
      targetType: "company",
      targetId: company._id,
      reason: req.validatedBody.reason,
      details: {
        previousStatus: previousCompany.status,
        status: company.status,
      },
    });
  }

  return res.status(200).json({
    data: {
      id: company.id,
      name: company.name,
      status: company.status,
    },
  });
}

async function findValidApplication(token) {
  const application = await CompanyApplication.findOne({
    status: "approved",
    invitationTokenHash: hashInvitationToken(token),
  });

  if (!application) {
    throw httpError(
      404,
      "INVALID_COMPANY_INVITATION",
      "Company invitation is invalid or has already been used",
    );
  }
  if (
    !application.invitationExpiresAt ||
    application.invitationExpiresAt <= new Date()
  ) {
    throw httpError(
      410,
      "COMPANY_INVITATION_EXPIRED",
      "Company invitation has expired",
    );
  }

  return application;
}

async function createCompanyForApplication(application) {
  let company = await Company.findOne({ applicationId: application._id });
  if (!company) {
    try {
      company = await Company.create({
        applicationId: application._id,
        name: application.companyName,
      });
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
      company = await Company.findOne({ applicationId: application._id });
      if (!company) {
        throw error;
      }
    }
  }

  return company;
}

async function ensureCompanyAdminMembership(company, user) {
  let membership = await CompanyMembership.findOne({
    companyId: company._id,
    userId: user._id,
  });
  let membershipCreated = false;
  let previousRole = membership?.role;

  if (!membership) {
    try {
      membership = await CompanyMembership.create({
        companyId: company._id,
        userId: user._id,
        role: "company_admin",
      });
      membershipCreated = true;
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
      membership = await CompanyMembership.findOne({
        companyId: company._id,
        userId: user._id,
      });
      if (!membership) {
        throw error;
      }
      previousRole = membership.role;
    }
  }
  if (membership.role !== "company_admin") {
    membership.role = "company_admin";
    await membership.save();
  }
  if (membershipCreated || previousRole !== "company_admin") {
    const updatedCompany = await Company.updateOne(
      { _id: company._id },
      { $inc: { companyAdminCount: 1 } },
    );
    if (updatedCompany.matchedCount !== 1) {
      if (membershipCreated) {
        await CompanyMembership.deleteOne({ _id: membership._id });
      } else {
        membership.role = previousRole;
        await membership.save();
      }
      throw new Error("Unable to update the company admin count");
    }
  }

  return membership;
}

export async function acceptCompanyInvitation(req, res, next) {
  const application = await findValidApplication(req.validatedBody.token);
  let user = req.user;

  if (user) {
    if (user.email !== application.email) {
      return next(
        httpError(
          403,
          "INVITATION_EMAIL_MISMATCH",
          "Sign in with the email address that received this invitation",
        ),
      );
    }
    if (!user.isEmailVerified) {
      user.isEmailVerified = true;
      await user.save();
    }
  } else {
    const existingUser = await User.findOne({ email: application.email });
    if (existingUser) {
      return next(
        httpError(
          409,
          "ACCOUNT_EXISTS",
          "This email already has an account. Sign in, then accept the invitation",
        ),
      );
    }
    if (!req.validatedBody.name || !req.validatedBody.password) {
      return next(
        httpError(
          400,
          "REGISTRATION_DETAILS_REQUIRED",
          "Name and password are required to create the invited account",
        ),
      );
    }

    const passwordHash = await bcrypt.hash(req.validatedBody.password, 12);
    user = await User.create({
      name: req.validatedBody.name,
      email: application.email,
      passwordHash,
      isEmailVerified: true,
    });
  }

  const company = await createCompanyForApplication(application);
  await ensureCompanyAdminMembership(company, user);
  const claimedAt = new Date();
  const claim = await CompanyApplication.updateOne(
    { _id: application._id, status: "approved" },
    {
      $set: {
        status: "claimed",
        companyId: company._id,
        claimedAt,
      },
      $unset: {
        activeEmail: "",
        invitationTokenHash: "",
        invitationExpiresAt: "",
      },
    },
  );

  if (claim.modifiedCount === 0) {
    const currentApplication = await CompanyApplication.findById(
      application._id,
    );
    if (
      currentApplication?.status !== "claimed" ||
      String(currentApplication.companyId) !== String(company._id)
    ) {
      return next(
        httpError(
          409,
          "INVITATION_ALREADY_CLAIMED",
          "Company invitation has already been used",
        ),
      );
    }
  }

  await recordAuditEvent({
    actorUserId: user._id,
    companyId: company._id,
    action: "company.application.claimed",
    targetType: "company_application",
    targetId: application._id,
  });

  if (!req.user) {
    issueAuthCookie(res, user);
  }
  return res.status(200).json({
    data: {
      user: toPublicUser(user),
      company: { id: company.id, name: company.name },
    },
  });
}

export async function listMyCompanies(req, res) {
    const memberships = await CompanyMembership.find({ userId: req.user._id })
      .populate("companyId", "name status")
      .populate("teamId", "name")
      .sort({ createdAt: 1 });

    return res.status(200).json({
      data: memberships
        .filter((membership) => membership.companyId)
        .map((membership) => ({
          company: {
            id: membership.companyId.id,
            name: membership.companyId.name,
            status: membership.companyId.status,
          },
          role: membership.role,
          team: membership.teamId
            ? { id: membership.teamId.id, name: membership.teamId.name }
            : null,
        })),
    });
  }

  export async function getCompanyWorkspace(req, res) {
    const membership = req.companyMembership;
    const memberFilter = { companyId: req.company._id };
    if (membership.role === "team_lead") {
      memberFilter.teamId = membership.teamId;
    } else if (membership.role === "worker") {
      memberFilter.userId = req.user._id;
    }

    const [memberships, teams] = await Promise.all([
      CompanyMembership.find(memberFilter)
        .populate("userId", "name email")
        .populate("teamId", "name")
        .sort({ createdAt: 1 }),
      CompanyTeam.find({
        companyId: req.company._id,
        ...(membership.role === "team_lead" || membership.role === "worker"
          ? { _id: membership.teamId }
          : {}),
      })
        .select("name")
        .sort({ name: 1 }),
    ]);

    return res.status(200).json({
      data: {
        company: {
          id: req.company.id,
          name: req.company.name,
          status: req.company.status,
        },
        membership: {
          role: membership.role,
          teamId: membership.teamId?.toString() || null,
        },
        teams: teams.map((team) => ({ id: team.id, name: team.name })),
        members: memberships
          .filter((item) => item.userId)
          .map((item) => ({
            id: item.id,
            name: item.userId.name,
            email: item.userId.email,
            role: item.role,
            team: item.teamId
              ? { id: item.teamId.id, name: item.teamId.name }
              : null,
          })),
      },
    });
  }

  export async function createCompanyTeam(req, res) {
    if (req.company.status !== "active") {
      throw httpError(409, "COMPANY_SUSPENDED", "Suspended companies cannot be changed");
    }

    const team = await CompanyTeam.create({
      companyId: req.company._id,
      name: req.validatedBody.name,
    });
    await recordAuditEvent({
      actorUserId: req.user._id,
      companyId: req.company._id,
      action: "company.team.created",
      targetType: "company_team",
      targetId: team._id,
    });
    return res.status(201).json({
      data: { id: team.id, name: team.name },
    });
  }

  export async function inviteCompanyMember(req, res, next) {
    if (req.company.status !== "active") {
      return next(
        httpError(409, "COMPANY_SUSPENDED", "Suspended companies cannot be changed"),
      );
    }

    const { email, role, teamId } = req.validatedBody;
    const invitedUser = await User.findOne({ email }).select("_id");
    if (
      invitedUser &&
      (await CompanyMembership.exists({
        companyId: req.company._id,
        userId: invitedUser._id,
      }))
    ) {
      return next(
        httpError(409, "ALREADY_A_COMPANY_MEMBER", "This user is already a company member"),
      );
    }

    let team = null;
    if (teamId) {
      team = await CompanyTeam.findOne({
        _id: teamId,
        companyId: req.company._id,
      });
      if (!team) {
        return next(httpError(404, "TEAM_NOT_FOUND", "Team not found"));
      }
    }

    const token = randomBytes(32).toString("hex");
    const invitation = await CompanyInvitation.findOneAndUpdate(
      { companyId: req.company._id, email, status: "pending" },
      {
        $set: {
          role,
          teamId: team?._id || null,
          tokenHash: hashInvitationToken(token),
          expiresAt: new Date(Date.now() + invitationLifetimeMs),
          createdBy: req.user._id,
        },
        $setOnInsert: { companyId: req.company._id, email },
      },
      {
        returnDocument: "after",
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
    await recordAuditEvent({
      actorUserId: req.user._id,
      companyId: req.company._id,
      action: "company.member.invited",
      targetType: "company_invitation",
      targetId: invitation._id,
      details: {
        role,
        teamId: team?._id || null,
      },
    });
    const invitationUrl = new URL(
      "/company-member-invitation",
      getClientOrigin(),
    );
    invitationUrl.searchParams.set("token", token);

    try {
      await sendCompanyMemberInvitationEmail(email, invitationUrl.toString(), {
        companyName: req.company.name,
        role,
        teamName: team?.name,
      });
    } catch (error) {
      return next(getEmailError(error, "company invitation"));
    }

    return res.status(201).json({
      data: {
        email: invitation.email,
        role: invitation.role,
        team: team ? { id: team.id, name: team.name } : null,
        expiresAt: invitation.expiresAt,
      },
    });
  }

  export async function updateCompanyMember(req, res, next) {
    if (req.company.status !== "active") {
      return next(
        httpError(409, "COMPANY_SUSPENDED", "Suspended companies cannot be changed"),
      );
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.membershipId)) {
      return next(httpError(404, "MEMBER_NOT_FOUND", "Company member not found"));
    }

    const membership = await CompanyMembership.findOne({
      _id: req.params.membershipId,
      companyId: req.company._id,
    });
    if (!membership) {
      return next(httpError(404, "MEMBER_NOT_FOUND", "Company member not found"));
    }

    const { role, teamId, reason } = req.validatedBody;
    let team = null;
    if (role !== "company_admin") {
      team = await CompanyTeam.findOne({
        _id: teamId,
        companyId: req.company._id,
      });
      if (!team) {
        return next(httpError(404, "TEAM_NOT_FOUND", "Team not found"));
      }
    }

    const previousRole = membership.role;
    const previousTeamId = membership.teamId?.toString() || null;
    const nextTeamId = team?._id || null;
    let updatedMembership = membership;
    if (
      previousRole !== role ||
      previousTeamId !== (nextTeamId?.toString() || null)
    ) {
      const demotingAdmin =
        previousRole === "company_admin" && role !== "company_admin";
      if (demotingAdmin) {
        const adminCountUpdate = await Company.updateOne(
          {
            _id: req.company._id,
            companyAdminCount: { $gt: 1 },
          },
          { $inc: { companyAdminCount: -1 } },
        );
        if (adminCountUpdate.matchedCount !== 1) {
          return next(
            httpError(
              409,
              "LAST_COMPANY_ADMIN",
              "A company must retain at least one Company Admin",
            ),
          );
        }
      }

      updatedMembership = await CompanyMembership.findOneAndUpdate(
        {
          _id: membership._id,
          companyId: req.company._id,
          role: previousRole,
          teamId: membership.teamId || null,
        },
        { $set: { role, teamId: nextTeamId } },
        { returnDocument: "after", runValidators: true },
      );
      if (!updatedMembership) {
        if (demotingAdmin) {
          await Company.updateOne(
            { _id: req.company._id },
            { $inc: { companyAdminCount: 1 } },
          );
        }
        return next(
          httpError(409, "MEMBER_CHANGED", "Company membership has changed"),
        );
      }

      if (previousRole !== "company_admin" && role === "company_admin") {
        const adminCountUpdate = await Company.updateOne(
          { _id: req.company._id },
          { $inc: { companyAdminCount: 1 } },
        );
        if (adminCountUpdate.matchedCount !== 1) {
          await CompanyMembership.findOneAndUpdate(
            {
              _id: updatedMembership._id,
              companyId: req.company._id,
              role,
              teamId: nextTeamId,
            },
            { $set: { role: previousRole, teamId: membership.teamId || null } },
          );
          return next(
            httpError(500, "COMPANY_UPDATE_FAILED", "Unable to update company membership"),
          );
        }
      }
      await User.updateOne(
        { _id: membership.userId },
        { $inc: { authVersion: 1 } },
      );
      await recordAuditEvent({
        actorUserId: req.user._id,
        companyId: req.company._id,
        action: "company.member.access_changed",
        targetType: "company_membership",
        targetId: membership._id,
        reason,
        details: {
          previousRole,
          role,
          previousTeamId,
          teamId: nextTeamId,
        },
      });
    }

    await updatedMembership.populate([
      { path: "userId", select: "name email" },
      { path: "teamId", select: "name" },
    ]);
    return res.status(200).json({
      data: {
        id: updatedMembership.id,
        name: updatedMembership.userId?.name || "",
        email: updatedMembership.userId?.email || "",
        role: updatedMembership.role,
        team: updatedMembership.teamId
          ? {
              id: updatedMembership.teamId.id,
              name: updatedMembership.teamId.name,
            }
          : null,
      },
    });
  }

  export async function removeCompanyMember(req, res, next) {
    if (req.company.status !== "active") {
      return next(
        httpError(409, "COMPANY_SUSPENDED", "Suspended companies cannot be changed"),
      );
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.membershipId)) {
      return next(httpError(404, "MEMBER_NOT_FOUND", "Company member not found"));
    }

    const membership = await CompanyMembership.findOne({
      _id: req.params.membershipId,
      companyId: req.company._id,
    });
    if (!membership) {
      return next(httpError(404, "MEMBER_NOT_FOUND", "Company member not found"));
    }
    const removingAdmin = membership.role === "company_admin";
    if (removingAdmin) {
      const adminCountUpdate = await Company.updateOne(
        {
          _id: req.company._id,
          companyAdminCount: { $gt: 1 },
        },
        { $inc: { companyAdminCount: -1 } },
      );
      if (adminCountUpdate.matchedCount !== 1) {
        return next(
          httpError(
            409,
            "LAST_COMPANY_ADMIN",
            "A company must retain at least one Company Admin",
          ),
        );
      }
    }

    try {
      await Workflow.updateMany(
        { companyId: req.company._id },
        { $pull: { assignedUserIds: membership.userId } },
      );
      const deleted = await CompanyMembership.deleteOne({
        _id: membership._id,
        companyId: req.company._id,
      });
      if (deleted.deletedCount !== 1) {
        if (removingAdmin) {
          await Company.updateOne(
            { _id: req.company._id },
            { $inc: { companyAdminCount: 1 } },
          );
        }
        return next(
          httpError(409, "MEMBER_CHANGED", "Company membership has changed"),
        );
      }
    } catch (error) {
      if (removingAdmin) {
        await Company.updateOne(
          { _id: req.company._id },
          { $inc: { companyAdminCount: 1 } },
        );
      }
      throw error;
    }
    await User.updateOne(
      { _id: membership.userId },
      { $inc: { authVersion: 1 } },
    );
    await recordAuditEvent({
      actorUserId: req.user._id,
      companyId: req.company._id,
      action: "company.member.removed",
      targetType: "company_membership",
      targetId: membership._id,
      reason: req.validatedBody.reason,
      details: {
        role: membership.role,
        teamId: membership.teamId || null,
      },
    });
    return res.status(204).end();
  }

  async function findValidMemberInvitation(token) {
    const invitation = await CompanyInvitation.findOne({
      status: "pending",
      tokenHash: hashInvitationToken(token),
    }).select("+tokenHash");
    if (!invitation) {
      throw httpError(
        404,
        "INVALID_COMPANY_INVITATION",
        "Company invitation is invalid or has already been used",
      );
    }
    if (invitation.expiresAt <= new Date()) {
      throw httpError(410, "COMPANY_INVITATION_EXPIRED", "Company invitation has expired");
    }
    return invitation;
  }

  export async function acceptCompanyMemberInvitation(req, res, next) {
    const invitation = await findValidMemberInvitation(req.validatedBody.token);
    const company = await Company.findById(invitation.companyId);
    if (!company || company.status !== "active") {
      return next(
        httpError(409, "COMPANY_UNAVAILABLE", "This company is not accepting members"),
      );
    }

    let user = req.user;
    if (user) {
      if (user.email !== invitation.email) {
        return next(
          httpError(
            403,
            "INVITATION_EMAIL_MISMATCH",
            "Sign in with the email address that received this invitation",
          ),
        );
      }
    } else {
      const existingUser = await User.findOne({ email: invitation.email });
      if (existingUser) {
        return next(
          httpError(
            409,
            "ACCOUNT_EXISTS",
            "This email already has an account. Sign in, then accept the invitation",
          ),
        );
      }
      if (!req.validatedBody.name || !req.validatedBody.password) {
        return next(
          httpError(
            400,
            "REGISTRATION_DETAILS_REQUIRED",
            "Name and password are required to create the invited account",
          ),
        );
      }
      user = await User.create({
        name: req.validatedBody.name,
        email: invitation.email,
        passwordHash: await bcrypt.hash(req.validatedBody.password, 12),
        isEmailVerified: true,
      });
    }

    if (!user.isEmailVerified) {
      user.isEmailVerified = true;
      await user.save();
    }

    const membership = await CompanyMembership.create({
      companyId: company._id,
      userId: user._id,
      role: invitation.role,
      teamId: invitation.teamId,
    });
    const isCompanyAdmin = membership.role === "company_admin";
    if (isCompanyAdmin) {
      const adminCountUpdate = await Company.updateOne(
        { _id: company._id },
        { $inc: { companyAdminCount: 1 } },
      );
      if (adminCountUpdate.matchedCount !== 1) {
        await CompanyMembership.deleteOne({ _id: membership._id });
        return next(
          httpError(500, "COMPANY_UPDATE_FAILED", "Unable to update company membership"),
        );
      }
    }
    const claimed = await CompanyInvitation.updateOne(
      {
        _id: invitation._id,
        status: "pending",
        tokenHash: invitation.tokenHash,
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: "accepted", acceptedAt: new Date() } },
    );
    if (claimed.modifiedCount !== 1) {
      if (isCompanyAdmin) {
        await Company.updateOne(
          { _id: company._id },
          { $inc: { companyAdminCount: -1 } },
        );
      }
      await CompanyMembership.deleteOne({ _id: membership._id });
      return next(
        httpError(409, "INVITATION_ALREADY_CLAIMED", "Company invitation has already been used"),
      );
    }

    await recordAuditEvent({
      actorUserId: user._id,
      companyId: company._id,
      action: "company.member.joined",
      targetType: "company_membership",
      targetId: membership._id,
      details: {
        role: membership.role,
        teamId: membership.teamId || null,
      },
    });

    if (!req.user) {
      issueAuthCookie(res, user);
    }
    return res.status(200).json({
      data: {
        user: toPublicUser(user),
        company: { id: company.id, name: company.name },
        role: membership.role,
      },
    });
  }

