import "dotenv/config";

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import mongoose from "mongoose";
import request from "supertest";

import transporter from "../src/config/mail.config.js";
import { backfillCompanyAdminCounts } from "../src/config/database.js";
import AuditLog from "../src/models/audit-log.model.js";
import Company from "../src/models/company.model.js";
import CompanyApplication from "../src/models/company-application.model.js";
import CompanyInvitation from "../src/models/company-invitation.model.js";
import CompanyMembership from "../src/models/company-membership.model.js";
import CompanyTeam from "../src/models/company-team.model.js";
import Execution from "../src/models/execution.model.js";
import Schedule from "../src/models/schedule.model.js";
import User from "../src/models/user.model.js";
import Workflow from "../src/models/workflow.model.js";
import EmailVerification from "../src/models/email-verification.model.js";
import MagicLink from "../src/models/magic-link.model.js";
import PasswordReset from "../src/models/password-reset.model.js";
import ScheduledOccurrence from "../src/models/scheduled-occurrence.model.js";
import WorkflowExecutionLock from "../src/models/workflow-execution-lock.model.js";
import { promoteSuperAdmin } from "../src/services/super-admin.service.js";
import {
  generateChallengeReference,
  getOtpExpiry,
  hashChallengeReference,
  hashOtp,
} from "../src/services/otp.service.js";
import {
  calculateNextRun,
  validateIanaTimezone,
} from "../src/services/schedule-recurrence.service.js";
import {
  acquireWorkflowLock,
  claimSchedule,
  markActiveExecutionsUncertain,
  processDueSchedules,
  recoverExpiredSchedulerState,
  releaseWorkflowLock,
  renewWorkflowLock,
  takeoverExpiredWorkflowLock,
  startScheduler,
  stopScheduler,
  waitForActiveExecutions,
} from "../src/services/scheduler.service.js";

const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const testMongoUri =
  process.env.MONGODB_TEST_URI ||
  "mongodb://127.0.0.1:27017/workflow_automation_test";

process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
const { default: app } = await import("../src/app.js");
const testPassword = randomBytes(24).toString("hex");

before(async () => {
  try {
    await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 3000 });
    await Promise.all([
      AuditLog.init(),
      User.init(),
      Company.init(),
      CompanyApplication.init(),
      CompanyInvitation.init(),
      CompanyMembership.init(),
      CompanyTeam.init(),
      Workflow.init(),
      Execution.init(),
      Schedule.init(),
      ScheduledOccurrence.init(),
      WorkflowExecutionLock.init(),
      MagicLink.createIndexes(),
      PasswordReset.createIndexes(),
    ]);
    await EmailVerification.createIndexes();
  } catch {
    throw new Error(
      "MongoDB integration tests require a reachable test database. Set MONGODB_TEST_URI to a dedicated test database.",
    );
  }
});

beforeEach(async () => {
  await Promise.all([
    AuditLog.deleteMany({}),
    User.deleteMany({}),
    Company.deleteMany({}),
    CompanyApplication.deleteMany({}),
    CompanyInvitation.deleteMany({}),
    CompanyMembership.deleteMany({}),
    CompanyTeam.deleteMany({}),
    Workflow.deleteMany({}),
    Execution.deleteMany({}),
    EmailVerification.deleteMany({}),
    MagicLink.deleteMany({}),
    PasswordReset.deleteMany({}),
    Schedule.deleteMany({}),
    ScheduledOccurrence.deleteMany({}),
    WorkflowExecutionLock.deleteMany({}),
  ]);
});

after(async () => {
  await stopScheduler();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

async function register(email, name = "Test User") {
  return request(app)
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({ name, email, password: testPassword });
}

async function login(email, password = testPassword) {
  return request
    .agent(app)
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email, password });
}

async function authenticatedAgent(email) {
  await register(email);
  const agent = request.agent(app);
  const response = await agent
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email, password: testPassword });
  assert.equal(response.status, 200);
  return agent;
}

async function superAdminAgent(email) {
  const agent = request.agent(app);
  const response = await agent
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({ name: "Super Admin", email, password: testPassword });
  assert.equal(response.status, 201);
  await User.updateOne(
    { email },
    { $set: { role: "super_admin", isEmailVerified: true } },
  );
  return agent;
}

async function saveScheduleWorkflowGraph(agent, workflowId) {
  return agent
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { label: "Schedule", config: { triggerType: "schedule" } },
        },
      ],
      edges: [],
    });
}

async function createLoginChallenge(email, otp, overrides = {}) {
  const user = await User.findOne({ email });
  const challengeId = generateChallengeReference();
  const challengeHash = hashChallengeReference(challengeId);
  const context = `login:${user.id}:${challengeHash}`;

  await EmailVerification.create({
    userId: user._id,
    purpose: "login",
    authVersion: user.authVersion,
    challengeHash,
    codeHash: hashOtp(otp, context),
    expiresAt: getOtpExpiry(),
    lastSentAt: new Date(),
    ...overrides,
  });

  return challengeId;
}

test("registers a user without returning or selecting the password hash", async () => {
  const agent = request.agent(app);
  const response = await agent
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({
      name: "Test User",
      email: "  User@Example.com  ",
      password: testPassword,
    });

  assert.equal(response.status, 201);
  assert.equal(response.body.data.email, "user@example.com");
  assert.equal(response.body.data.role, "user");
  assert.equal(response.body.data.isEmailVerified, false);
  assert.equal(Object.hasOwn(response.body.data, "passwordHash"), false);
  assert.match(response.headers["set-cookie"][0], /HttpOnly/i);
  const currentUser = await agent.get("/api/auth/me");
  assert.equal(currentUser.status, 200);
  assert.equal(currentUser.body.data.email, "user@example.com");

  const storedUser = await User.findOne({ email: "user@example.com" }).select(
    "+passwordHash",
  );
  assert.ok(storedUser.passwordHash);
  assert.equal(Object.hasOwn(storedUser.toJSON(), "passwordHash"), false);
});

test("promotes only verified accounts and invalidates their existing sessions", async () => {
  const agent = request.agent(app);
  await agent
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({
      name: "Promotion User",
      email: "promote@example.com",
      password: testPassword,
    });
  await User.updateOne(
    { email: "promote@example.com" },
    { $set: { isEmailVerified: true } },
  );

  const promoted = await promoteSuperAdmin(" PROMOTE@EXAMPLE.COM ");
  const user = await User.findOne({ email: "promote@example.com" });

  assert.equal(promoted, true);
  assert.equal(user.role, "super_admin");
  assert.equal(user.authVersion, 1);
  assert.equal((await agent.get("/api/admin/me")).status, 401);
  assert.equal(await promoteSuperAdmin("promote@example.com"), false);
  assert.equal(
    (await User.findOne({ email: "promote@example.com" })).authVersion,
    1,
  );
});

test("rejects promoting missing or unverified accounts", async () => {
  await assert.rejects(
    promoteSuperAdmin("missing@example.com"),
    /No account exists/,
  );

  await register("unverified-promotion@example.com");
  await assert.rejects(
    promoteSuperAdmin("unverified-promotion@example.com"),
    /email must be verified/,
  );
  const user = await User.findOne({ email: "unverified-promotion@example.com" });
  assert.equal(user.role, "user");
  assert.equal(user.authVersion, 0);
});

test("Super Admin API requires authentication and rejects regular users", async () => {
  const unauthenticated = await request(app).get("/api/admin/me");
  assert.equal(unauthenticated.status, 401);
  assert.equal((await request(app).get("/api/admin/audit-log")).status, 401);

  const regularUser = await authenticatedAgent("regular-admin-api@example.com");
  const forbidden = await regularUser.get("/api/admin/me");
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error.code, "FORBIDDEN");
  assert.equal((await regularUser.get("/api/admin/audit-log")).status, 403);
  assert.equal((await regularUser.get("/api/admin/users")).status, 403);
});

test("Super Admin API returns only the authenticated admin's public identity", async () => {
  const admin = request.agent(app);
  const registration = await admin
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({
      name: "Admin User",
      email: "admin-api@example.com",
      password: testPassword,
    });
  assert.equal(registration.status, 201);

  await User.updateOne(
    { email: "admin-api@example.com" },
    { $set: { role: "super_admin", isEmailVerified: true } },
  );

  const response = await admin.get("/api/admin/me");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, {
    id: (await User.findOne({ email: "admin-api@example.com" })).id,
    name: "Admin User",
    email: "admin-api@example.com",
    role: "super_admin",
  });
  const adminUser = await User.findOne({ email: "admin-api@example.com" });
  await AuditLog.create({
    actorUserId: adminUser._id,
    action: "company.application.approved",
    targetType: "company_application",
    targetId: new mongoose.Types.ObjectId(),
    result: "success",
    reason: "Approved for onboarding",
  });
  const auditResponse = await admin.get("/api/admin/audit-log");
  assert.equal(auditResponse.status, 200);
  assert.equal(auditResponse.body.data.length, 1);
  assert.equal(auditResponse.body.data[0].actor.email, "admin-api@example.com");
  assert.equal(auditResponse.body.data[0].reason, "Approved for onboarding");
  assert.equal(
    Object.hasOwn(auditResponse.body.data[0], "invitationTokenHash"),
    false,
  );
});

test("Super Admin directories search and paginate safe user and company data", async () => {
  const admin = await superAdminAgent("root-admin@example.com");
  const firstEmail = "directory-alpha@example.com";
  const secondEmail = "directory-beta@example.com";
  await authenticatedAgent(firstEmail);
  await authenticatedAgent(secondEmail);
  await authenticatedAgent("legacy-user@example.com");
  const firstUser = await User.findOne({ email: firstEmail });
  const secondUser = await User.findOne({ email: secondEmail });
  const legacyUser = await User.findOne({ email: "legacy-user@example.com" });
  await User.collection.updateOne(
    { _id: legacyUser._id },
    { $unset: { role: "" } },
  );
  const application = await CompanyApplication.create({
    companyName: "Directory Company",
    contactName: "Directory Contact",
    email: firstEmail,
    activeEmail: firstEmail,
  });
  const company = await Company.create({
    applicationId: application._id,
    name: application.companyName,
    companyAdminCount: 1,
  });
  const team = await CompanyTeam.create({
    companyId: company._id,
    name: "Directory Team",
  });
  await CompanyMembership.create([
    {
      companyId: company._id,
      userId: firstUser._id,
      role: "company_admin",
    },
    {
      companyId: company._id,
      userId: secondUser._id,
      role: "worker",
      teamId: team._id,
    },
  ]);
  await Workflow.create({
    ownerId: firstUser._id,
    companyId: company._id,
    name: "Directory workflow",
  });

  const userPage = await admin.get(
    "/api/admin/users?search=directory&limit=1&page=1",
  );
  assert.equal(userPage.status, 200);
  assert.equal(userPage.body.data.pagination.total, 2);
  assert.equal(userPage.body.data.pagination.totalPages, 2);
  assert.equal(userPage.body.data.users.length, 1);
  assert.equal(Object.hasOwn(userPage.body.data.users[0], "passwordHash"), false);
  assert.equal(Object.hasOwn(userPage.body.data.users[0], "authVersion"), false);

  const alpha = await admin.get(
    "/api/admin/users?search=directory-alpha@example.com",
  );
  assert.equal(alpha.status, 200);
  assert.equal(alpha.body.data.users[0].companies[0].company.name, "Directory Company");
  assert.equal(alpha.body.data.users[0].companies[0].role, "company_admin");
  const legacy = await admin.get("/api/admin/users?search=legacy-user");
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.data.users[0].role, "user");
  const escapedSearch = await admin.get("/api/admin/users?search=.*");
  assert.equal(escapedSearch.status, 200);
  assert.equal(escapedSearch.body.data.pagination.total, 0);
  const invalidPage = await admin.get("/api/admin/users?page=0");
  assert.equal(invalidPage.status, 400);

  const companyPage = await admin.get(
    "/api/admin/companies?search=Directory%20Company&status=active",
  );
  assert.equal(companyPage.status, 200);
  assert.equal(companyPage.body.data.companies.length, 1);
  assert.equal(companyPage.body.data.companies[0].counts.members, 2);
  assert.equal(companyPage.body.data.companies[0].counts.admins, 1);

  const detail = await admin.get(`/api/admin/companies/${company.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.company.application.email, firstEmail);
  assert.equal(detail.body.data.company.counts.workers, 1);
  assert.equal(detail.body.data.company.counts.workflows, 1);
  assert.equal(detail.body.data.company.teams[0].memberCount, 1);
  assert.equal((await admin.get("/api/admin/companies/not-an-id")).status, 404);

  const memberPage = await admin.get(
    `/api/admin/companies/${company.id}/members?limit=1&page=2`,
  );
  assert.equal(memberPage.status, 200);
  assert.equal(memberPage.body.data.pagination.total, 2);
  assert.equal(memberPage.body.data.members.length, 1);
  assert.equal(
    Object.hasOwn(memberPage.body.data.members[0].user, "passwordHash"),
    false,
  );
  assert.equal(
    Object.hasOwn(memberPage.body.data.members[0].user, "authVersion"),
    false,
  );
});

test("Super Admin API rejects an unverified account", async () => {
  await register("unverified-admin@example.com");
  await User.updateOne(
    { email: "unverified-admin@example.com" },
    { $set: { role: "super_admin" } },
  );

  const admin = request.agent(app);
  const loginResponse = await admin
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "unverified-admin@example.com", password: testPassword });
  assert.equal(loginResponse.status, 200);

  const response = await admin.get("/api/admin/me");
  assert.equal(response.status, 403);
});

test("company applications normalize details and prevent duplicate active requests", async () => {
  const response = await request(app)
    .post("/api/company/applications")
    .set("Origin", clientOrigin)
    .send({
      companyName: "  Example Company  ",
      contactName: "  Company Contact  ",
      email: "  Contact@Example.com ",
    });

  assert.equal(response.status, 201);
  assert.match(response.body.data.message, /submitted for review/);
  const application = await CompanyApplication.findOne({
    email: "contact@example.com",
  }).select("+activeEmail");
  assert.equal(application.companyName, "Example Company");
  assert.equal(application.contactName, "Company Contact");
  assert.equal(application.status, "pending");
  assert.equal(application.activeEmail, "contact@example.com");

  const duplicate = await request(app)
    .post("/api/company/applications")
    .set("Origin", clientOrigin)
    .send({
      companyName: "Another Company",
      contactName: "Other Contact",
      email: "contact@example.com",
    });
  assert.equal(duplicate.status, 409);
});

test("legacy companies backfill their current Company Admin count", async () => {
  const companyWithAdmins = await Company.create({
    applicationId: new mongoose.Types.ObjectId(),
    name: "Legacy Company",
  });
  const companyWithoutAdmins = await Company.create({
    applicationId: new mongoose.Types.ObjectId(),
    name: "Legacy Empty Company",
  });
  await CompanyMembership.create([
    {
      companyId: companyWithAdmins._id,
      userId: new mongoose.Types.ObjectId(),
      role: "company_admin",
    },
    {
      companyId: companyWithAdmins._id,
      userId: new mongoose.Types.ObjectId(),
      role: "company_admin",
    },
  ]);
  await Company.updateMany(
    { _id: { $in: [companyWithAdmins._id, companyWithoutAdmins._id] } },
    { $unset: { companyAdminCount: "" } },
  );

  await backfillCompanyAdminCounts();

  assert.equal(
    (await Company.findById(companyWithAdmins._id)).companyAdminCount,
    2,
  );
  assert.equal(
    (await Company.findById(companyWithoutAdmins._id)).companyAdminCount,
    0,
  );
});

test("Super Admin reviews applications and approval invitation creates a company admin", async () => {
  const admin = await superAdminAgent("company-review-admin@example.com");
  const submission = await request(app)
    .post("/api/company/applications")
    .set("Origin", clientOrigin)
    .send({
      companyName: "Northwind",
      contactName: "Alex Admin",
      email: "alex@northwind.example",
    });
  const application = await CompanyApplication.findOne({
    email: "alex@northwind.example",
  });

  const originalSendMail = transporter.sendMail;
  const originalSmtpUser = process.env.SMTP_USER;
  const originalSmtpPass = process.env.SMTP_PASS;
  const sentEmails = [];
  process.env.SMTP_USER = "test@example.com";
  process.env.SMTP_PASS = "test-password";
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "company-invitation-test" };
  };

  try {
    const list = await admin.get("/api/admin/company-applications");
    assert.equal(list.status, 200);
    assert.equal(list.body.data[0].email, "alex@northwind.example");
    assert.equal(Object.hasOwn(list.body.data[0], "invitationTokenHash"), false);

    const approved = await admin
      .post(`/api/admin/company-applications/${application.id}/approve`)
      .set("Origin", clientOrigin);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.status, "approved");
    assert.equal(
      await AuditLog.countDocuments({
        action: "company.application.approved",
        targetId: application._id,
      }),
      1,
    );
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].text, /expires in 7 days/);

    const token = sentEmails[0].text.match(/token=([\da-f]{64})/i)?.[1];
    assert.ok(token);
    const storedApplication = await CompanyApplication.findById(application._id)
      .select("+invitationTokenHash");
    assert.notEqual(storedApplication.invitationTokenHash, token);
    assert.ok(storedApplication.invitationSentAt);

    const accepted = await request(app)
      .post("/api/company/invitations/accept")
      .set("Origin", clientOrigin)
      .send({ token, name: "Alex Admin", password: testPassword });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.user.email, "alex@northwind.example");
    assert.equal(accepted.body.data.company.name, "Northwind");
    assert.equal(accepted.body.data.user.isEmailVerified, true);
    assert.match(accepted.headers["set-cookie"][0], /HttpOnly/i);

    const company = await Company.findOne({ applicationId: application._id });
    const user = await User.findOne({ email: "alex@northwind.example" });
    const membership = await CompanyMembership.findOne({
      companyId: company._id,
      userId: user._id,
    });
    assert.equal(company.status, "active");
    assert.equal(membership.role, "company_admin");
    assert.equal(company.companyAdminCount, 1);
    assert.equal(
      (await CompanyApplication.findById(application._id)).status,
      "claimed",
    );

    const replay = await request(app)
      .post("/api/company/invitations/accept")
      .set("Origin", clientOrigin)
      .send({ token, name: "Alex Admin", password: testPassword });
    assert.equal(replay.status, 404);
  } finally {
    transporter.sendMail = originalSendMail;
    if (originalSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = originalSmtpUser;
    if (originalSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = originalSmtpPass;
  }
});

test("Company Admins manage team invitations without exposing other companies or personal workflows", async () => {
  const ownerEmail = "company-owner@example.com";
  const owner = request.agent(app);
  const ownerRegistration = await owner
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({ name: "Company Owner", email: ownerEmail, password: testPassword });
  assert.equal(ownerRegistration.status, 201);
  await User.updateOne({ email: ownerEmail }, { $set: { isEmailVerified: true } });
  const application = await CompanyApplication.create({
    companyName: "Northwind",
    contactName: "Company Owner",
    email: ownerEmail,
    activeEmail: ownerEmail,
  });
  const company = await Company.create({
    applicationId: application._id,
    name: application.companyName,
    companyAdminCount: 1,
  });
  const ownerUser = await User.findOne({ email: ownerEmail });
  await CompanyMembership.create({
    companyId: company._id,
    userId: ownerUser._id,
    role: "company_admin",
  });

  const createdTeam = await owner
    .post(`/api/company/${company.id}/teams`)
    .set("Origin", clientOrigin)
    .send({ name: "Operations" });
  assert.equal(createdTeam.status, 201);

  const workerEmail = "team-worker@example.com";
  const worker = await authenticatedAgent(workerEmail);
  const personalWorkflow = await worker
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(personalWorkflow.status, 201);

  const originalSendMail = transporter.sendMail;
  const originalSmtpUser = process.env.SMTP_USER;
  const originalSmtpPass = process.env.SMTP_PASS;
  const sentEmails = [];
  process.env.SMTP_USER = "test@example.com";
  process.env.SMTP_PASS = "test-password";
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "company-member-invitation-test" };
  };

  try {
    const sent = await owner
      .post(`/api/company/${company.id}/invitations`)
      .set("Origin", clientOrigin)
      .send({
        email: workerEmail,
        role: "worker",
        teamId: createdTeam.body.data.id,
      });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.data.role, "worker");
    const token = sentEmails[0].text.match(/token=([\da-f]{64})/i)?.[1];
    assert.ok(token);
    const storedInvitation = await CompanyInvitation.findOne({
      companyId: company._id,
      email: workerEmail,
    }).select("+tokenHash");
    assert.notEqual(storedInvitation.tokenHash, token);

    const accepted = await worker
      .post("/api/company/invitations/members/accept")
      .set("Origin", clientOrigin)
      .send({ token });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.role, "worker");
    assert.equal(accepted.body.data.user.isEmailVerified, true);

    const teamLeadEmail = "team-lead@example.com";
    const teamLeadInvitation = await owner
      .post(`/api/company/${company.id}/invitations`)
      .set("Origin", clientOrigin)
      .send({
        email: teamLeadEmail,
        role: "team_lead",
        teamId: createdTeam.body.data.id,
      });
    assert.equal(teamLeadInvitation.status, 201);
    const teamLeadToken = sentEmails[1].text.match(/token=([\da-f]{64})/i)?.[1];
    assert.ok(teamLeadToken);
    const teamLead = request.agent(app);
    const teamLeadAccepted = await teamLead
      .post("/api/company/invitations/members/accept")
      .set("Origin", clientOrigin)
      .send({
        token: teamLeadToken,
        name: "Team Lead",
        password: testPassword,
      });
    assert.equal(teamLeadAccepted.status, 200);
    assert.equal(teamLeadAccepted.body.data.role, "team_lead");

    const secondAdminEmail = "second-company-admin@example.com";
    const secondAdminInvitation = await owner
      .post(`/api/company/${company.id}/invitations`)
      .set("Origin", clientOrigin)
      .send({ email: secondAdminEmail, role: "company_admin" });
    assert.equal(secondAdminInvitation.status, 201);
    const secondAdminToken = sentEmails[2].text.match(/token=([\da-f]{64})/i)?.[1];
    assert.ok(secondAdminToken);
    const secondAdmin = request.agent(app);
    const secondAdminAccepted = await secondAdmin
      .post("/api/company/invitations/members/accept")
      .set("Origin", clientOrigin)
      .send({
        token: secondAdminToken,
        name: "Second Company Admin",
        password: testPassword,
      });
    assert.equal(secondAdminAccepted.status, 200);
    assert.equal(secondAdminAccepted.body.data.role, "company_admin");
    assert.equal(
      (await Company.findById(company._id)).companyAdminCount,
      2,
    );

    const companyWorkflowResponse = await owner
      .post("/api/workflows")
      .set("Origin", clientOrigin)
      .send({
        companyId: company.id,
        teamId: createdTeam.body.data.id,
        name: "Team workflow",
        description: "",
      });
    assert.equal(companyWorkflowResponse.status, 201);
    const companyWorkflow = companyWorkflowResponse.body.data;
    assert.equal(companyWorkflow.permissions.canManage, true);
    assert.equal(Object.hasOwn(companyWorkflow, "webhookTokenHash"), false);
    const configuredWorkflow = await owner
      .patch(`/api/workflows/${companyWorkflow._id}`)
      .set("Origin", clientOrigin)
      .send({
        nodes: [
          {
            id: "trigger",
            type: "trigger",
            data: {
              label: "Manual",
              config: { triggerType: "manual" },
            },
          },
        ],
        edges: [],
      });
    assert.equal(configuredWorkflow.status, 200);

    const workerWorkflows = await worker.get(
      `/api/workflows?companyId=${company.id}`,
    );
    assert.equal(workerWorkflows.status, 200);
    assert.equal(workerWorkflows.body.data.length, 1);
    assert.equal(workerWorkflows.body.data[0].permissions.canManage, false);

    const workerWorkflow = await worker.get(
      `/api/workflows/${companyWorkflow._id}`,
    );
    assert.equal(workerWorkflow.status, 200);
    const workerUpdate = await worker
      .patch(`/api/workflows/${companyWorkflow._id}`)
      .set("Origin", clientOrigin)
      .send({ description: "Not allowed" });
    assert.equal(workerUpdate.status, 404);

    const teamLeadUpdate = await teamLead
      .patch(`/api/workflows/${companyWorkflow._id}`)
      .set("Origin", clientOrigin)
      .send({ description: "Managed by team lead" });
    assert.equal(teamLeadUpdate.status, 200);
    assert.equal(teamLeadUpdate.body.data.description, "Managed by team lead");

    const manualRun = await worker
      .post(`/api/workflows/${companyWorkflow._id}/execute`)
      .set("Origin", clientOrigin)
      .send({});
    assert.equal(manualRun.status, 200);
    const executionDetail = await worker.get(
      `/api/executions/${manualRun.body.data.executionId}`,
    );
    assert.equal(executionDetail.status, 200);
    assert.equal(executionDetail.body.data.companyId, company.id);

    const teamLeadWorkspace = await teamLead.get(
      `/api/company/${company.id}/workspace`,
    );
    assert.equal(teamLeadWorkspace.status, 200);
    assert.equal(teamLeadWorkspace.body.data.members.length, 2);

    const workspace = await worker.get(
      `/api/company/${company.id}/workspace`,
    );
    assert.equal(workspace.status, 200);
    assert.equal(workspace.body.data.members.length, 1);
    assert.equal(workspace.body.data.members[0].email, workerEmail);
    assert.equal(workspace.body.data.teams.length, 1);

    const forbiddenTeam = await worker
      .post(`/api/company/${company.id}/teams`)
      .set("Origin", clientOrigin)
      .send({ name: "Unauthorized" });
    assert.equal(forbiddenTeam.status, 403);

    const otherApplication = await CompanyApplication.create({
      companyName: "Contoso",
      contactName: "Other Owner",
      email: "other-owner@example.com",
      activeEmail: "other-owner@example.com",
    });
    const otherCompany = await Company.create({
      applicationId: otherApplication._id,
      name: otherApplication.companyName,
    });
    const foreignWorkspace = await worker.get(
      `/api/company/${otherCompany.id}/workspace`,
    );
    assert.equal(foreignWorkspace.status, 403);
    const unauthorizedCompanyList = await worker.get(
      `/api/workflows?companyId=${otherCompany.id}`,
    );
    assert.equal(unauthorizedCompanyList.status, 200);
    assert.equal(unauthorizedCompanyList.body.data.length, 0);

    const adminWorkspace = await owner.get(
      `/api/company/${company.id}/workspace`,
    );
    assert.equal(adminWorkspace.status, 200);
    assert.equal(adminWorkspace.body.data.members.length, 4);

    const preservedWorkflow = await worker.get("/api/workflows");
    assert.equal(preservedWorkflow.status, 200);
    assert.equal(preservedWorkflow.body.data.length, 2);
    assert.ok(
      preservedWorkflow.body.data.some(
        (workflow) => workflow._id === personalWorkflow.body.data._id,
      ),
    );

    const replay = await worker
      .post("/api/company/invitations/members/accept")
      .set("Origin", clientOrigin)
      .send({ token });
    assert.equal(replay.status, 404);
  } finally {
    transporter.sendMail = originalSendMail;
    if (originalSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = originalSmtpUser;
    if (originalSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = originalSmtpPass;
  }
});

test("Super Admin suspension blocks new company executions and pauses schedules", async () => {
  const ownerEmail = "suspension-owner@example.com";
  const owner = await authenticatedAgent(ownerEmail);
  await User.updateOne({ email: ownerEmail }, { $set: { isEmailVerified: true } });
  const ownerUser = await User.findOne({ email: ownerEmail });
  const application = await CompanyApplication.create({
    companyName: "Suspension Test",
    contactName: "Owner",
    email: ownerEmail,
    activeEmail: ownerEmail,
  });
  const company = await Company.create({
    applicationId: application._id,
    name: application.companyName,
    companyAdminCount: 1,
  });
  await CompanyMembership.create({
    companyId: company._id,
    userId: ownerUser._id,
    role: "company_admin",
  });
  const credential = randomBytes(32).toString("base64url");
  const workflow = await Workflow.create({
    ownerId: ownerUser._id,
    companyId: company._id,
    name: "Suspended webhook",
    active: true,
    webhookTokenHash: createHash("sha256").update(credential).digest("hex"),
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { label: "Webhook", config: { triggerType: "webhook" } },
      },
    ],
    edges: [],
  });
  const schedule = await Schedule.create({
    ownerId: ownerUser._id,
    companyId: company._id,
    workflowId: workflow._id,
    type: "interval",
    intervalMinutes: 15,
    timezone: "UTC",
    nextRunAt: new Date(Date.now() - 60_000),
    active: true,
    status: "active",
  });
  const admin = await superAdminAgent("suspension-super-admin@example.com");

  const before = await request(app)
    .post(`/api/webhooks/${workflow.id}`)
    .set("Authorization", `Bearer ${credential}`)
    .set("Content-Type", "application/json")
    .send({});
  assert.equal(before.status, 200);

  const suspended = await admin
    .patch(`/api/admin/companies/${company.id}/status`)
    .set("Origin", clientOrigin)
    .send({ status: "suspended" });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.data.status, "suspended");
  const suspensionEvent = await AuditLog.findOne({
    action: "company.status.changed",
    targetId: company._id,
  });
  assert.equal(suspensionEvent.details.previousStatus, "active");
  assert.equal(suspensionEvent.details.status, "suspended");
  assert.equal((await Schedule.findById(schedule._id)).status, "paused");

  const blockedWebhook = await request(app)
    .post(`/api/webhooks/${workflow.id}`)
    .set("Authorization", `Bearer ${credential}`)
    .set("Content-Type", "application/json")
    .send({});
  assert.equal(blockedWebhook.status, 404);
  const blockedManualRun = await owner
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(blockedManualRun.status, 409);

  await Schedule.updateOne(
    { _id: schedule._id },
    {
      $set: {
        status: "active",
        active: true,
        nextRunAt: new Date(Date.now() - 60_000),
      },
    },
  );
  const executionCount = await Execution.countDocuments({
    companyId: company._id,
  });
  await processDueSchedules(new Date());
  assert.equal((await Schedule.findById(schedule._id)).status, "paused");
  assert.equal(
    await Execution.countDocuments({ companyId: company._id }),
    executionCount,
  );

  const reactivated = await admin
    .patch(`/api/admin/companies/${company.id}/status`)
    .set("Origin", clientOrigin)
    .send({ status: "active" });
  assert.equal(reactivated.status, 200);
  assert.equal((await Schedule.findById(schedule._id)).status, "paused");
});

test("Company Admin membership changes are scoped, audited, and revoke removed access", async () => {
  const adminEmail = "membership-admin@example.com";
  const workerEmail = "membership-worker@example.com";
  const admin = await authenticatedAgent(adminEmail);
  const worker = await authenticatedAgent(workerEmail);
  const adminUser = await User.findOne({ email: adminEmail });
  const workerUser = await User.findOne({ email: workerEmail });
  const application = await CompanyApplication.create({
    companyName: "Membership Test",
    contactName: "Admin",
    email: adminEmail,
    activeEmail: adminEmail,
  });
  const company = await Company.create({
    applicationId: application._id,
    name: application.companyName,
    companyAdminCount: 1,
  });
  const team = await CompanyTeam.create({
    companyId: company._id,
    name: "Operations",
  });
  const adminMembership = await CompanyMembership.create({
    companyId: company._id,
    userId: adminUser._id,
    role: "company_admin",
  });
  const workerMembership = await CompanyMembership.create({
    companyId: company._id,
    userId: workerUser._id,
    role: "worker",
    teamId: team._id,
  });
  const personalWorkflow = await Workflow.create({
    ownerId: workerUser._id,
    name: "Personal workflow",
  });
  const companyWorkflow = await Workflow.create({
    ownerId: adminUser._id,
    companyId: company._id,
    teamId: team._id,
    assignedUserIds: [workerUser._id],
    name: "Assigned workflow",
  });

  const lastAdminDemotion = await admin
    .patch(`/api/company/${company.id}/members/${adminMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "worker", teamId: team.id });
  assert.equal(lastAdminDemotion.status, 409);
  assert.equal(lastAdminDemotion.body.error.code, "LAST_COMPANY_ADMIN");
  const lastAdminRemoval = await admin
    .delete(`/api/company/${company.id}/members/${adminMembership.id}`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(lastAdminRemoval.status, 409);
  assert.equal(lastAdminRemoval.body.error.code, "LAST_COMPANY_ADMIN");

  const forbiddenUpdate = await worker
    .patch(`/api/company/${company.id}/members/${workerMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "team_lead", teamId: team.id });
  assert.equal(forbiddenUpdate.status, 403);

  const foreignCompany = await Company.create({
    applicationId: new mongoose.Types.ObjectId(),
    name: "Another Company",
  });
  const foreignTeam = await CompanyTeam.create({
    companyId: foreignCompany._id,
    name: "Foreign Team",
  });
  const foreignMembership = await CompanyMembership.create({
    companyId: foreignCompany._id,
    userId: workerUser._id,
    role: "worker",
    teamId: foreignTeam._id,
  });
  const crossCompanyTeam = await admin
    .patch(`/api/company/${company.id}/members/${workerMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "team_lead", teamId: foreignTeam.id });
  assert.equal(crossCompanyTeam.status, 404);
  const crossCompanyMember = await admin
    .patch(`/api/company/${company.id}/members/${foreignMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "team_lead", teamId: team.id });
  assert.equal(crossCompanyMember.status, 404);

  await authenticatedAgent("second-membership-admin@example.com");
  const secondAdmin = await User.findOne({
    email: "second-membership-admin@example.com",
  });
  const secondAdminMembership = await CompanyMembership.create({
    companyId: company._id,
    userId: secondAdmin._id,
    role: "company_admin",
  });
  await Company.updateOne(
    { _id: company._id },
    { $inc: { companyAdminCount: 1 } },
  );
  const demotedAdmin = await admin
    .patch(`/api/company/${company.id}/members/${secondAdminMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "worker", teamId: team.id });
  assert.equal(demotedAdmin.status, 200);
  assert.equal((await Company.findById(company._id)).companyAdminCount, 1);
  const promotedAdmin = await admin
    .patch(`/api/company/${company.id}/members/${secondAdminMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ role: "company_admin", teamId: null });
  assert.equal(promotedAdmin.status, 200);
  assert.equal((await Company.findById(company._id)).companyAdminCount, 2);
  const removedAdmin = await admin
    .delete(`/api/company/${company.id}/members/${secondAdminMembership.id}`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(removedAdmin.status, 204);
  assert.equal((await Company.findById(company._id)).companyAdminCount, 1);

  const changed = await admin
    .patch(`/api/company/${company.id}/members/${workerMembership.id}`)
    .set("Origin", clientOrigin)
    .send({
      role: "team_lead",
      teamId: team.id,
      reason: "Assign workflow ownership",
    });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.role, "team_lead");
  assert.equal(changed.body.data.team.id, team.id);
  assert.equal((await worker.get("/api/company/mine")).status, 401);

  const changeEvent = await AuditLog.findOne({
    action: "company.member.access_changed",
    targetId: workerMembership._id,
  });
  assert.equal(changeEvent.actorUserId.toString(), adminUser._id.toString());
  assert.equal(changeEvent.reason, "Assign workflow ownership");
  assert.equal(changeEvent.details.previousRole, "worker");
  assert.equal(changeEvent.details.role, "team_lead");
  assert.equal(changeEvent.result, "success");

  const removed = await admin
    .delete(`/api/company/${company.id}/members/${workerMembership.id}`)
    .set("Origin", clientOrigin)
    .send({ reason: "Access no longer required" });
  assert.equal(removed.status, 204);
  assert.equal(
    await CompanyMembership.exists({ _id: workerMembership._id }),
    null,
  );
  assert.equal(
    (await Workflow.findById(companyWorkflow._id)).assignedUserIds.length,
    0,
  );
  assert.ok(await Workflow.findById(personalWorkflow._id));
  assert.equal((await worker.get("/api/company/mine")).status, 401);
  const removalEvent = await AuditLog.findOne({
    action: "company.member.removed",
    targetId: workerMembership._id,
  });
  assert.equal(removalEvent.actorUserId.toString(), adminUser._id.toString());
  assert.equal(removalEvent.reason, "Access no longer required");
});

test("concurrent Company Admin demotions preserve one active administrator", async () => {
  const firstEmail = "concurrent-admin-first@example.com";
  const secondEmail = "concurrent-admin-second@example.com";
  const firstAdmin = await authenticatedAgent(firstEmail);
  const secondAdmin = await authenticatedAgent(secondEmail);
  const firstUser = await User.findOne({ email: firstEmail });
  const secondUser = await User.findOne({ email: secondEmail });
  const application = await CompanyApplication.create({
    companyName: "Concurrent Admin Test",
    contactName: "Admins",
    email: firstEmail,
    activeEmail: firstEmail,
  });
  const company = await Company.create({
    applicationId: application._id,
    name: application.companyName,
    companyAdminCount: 2,
  });
  const team = await CompanyTeam.create({
    companyId: company._id,
    name: "Operations",
  });
  const firstMembership = await CompanyMembership.create({
    companyId: company._id,
    userId: firstUser._id,
    role: "company_admin",
  });
  const secondMembership = await CompanyMembership.create({
    companyId: company._id,
    userId: secondUser._id,
    role: "company_admin",
  });

  const [firstChange, secondChange] = await Promise.all([
    firstAdmin
      .patch(`/api/company/${company.id}/members/${secondMembership.id}`)
      .set("Origin", clientOrigin)
      .send({ role: "worker", teamId: team.id }),
    secondAdmin
      .patch(`/api/company/${company.id}/members/${firstMembership.id}`)
      .set("Origin", clientOrigin)
      .send({ role: "worker", teamId: team.id }),
  ]);
  assert.equal(
    [firstChange, secondChange].filter((response) => response.status === 200)
      .length,
    1,
  );
  assert.equal(
    await CompanyMembership.countDocuments({
      companyId: company._id,
      role: "company_admin",
    }),
    1,
  );
  assert.equal((await Company.findById(company._id)).companyAdminCount, 1);
});

test("denial reason stays private and existing users keep personal workflows", async () => {
  const admin = await superAdminAgent("company-review-admin@example.com");
  const denialSubmission = await request(app)
    .post("/api/company/applications")
    .set("Origin", clientOrigin)
    .send({
      companyName: "Denied Company",
      contactName: "Denied Contact",
      email: "denied@example.com",
    });
  const deniedApplication = await CompanyApplication.findOne({
    email: "denied@example.com",
  });

  const originalSendMail = transporter.sendMail;
  const originalSmtpUser = process.env.SMTP_USER;
  const originalSmtpPass = process.env.SMTP_PASS;
  const sentEmails = [];
  process.env.SMTP_USER = "test@example.com";
  process.env.SMTP_PASS = "test-password";
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "company-denial-test" };
  };

  try {
    const denied = await admin
      .post(
        `/api/admin/company-applications/${deniedApplication.id}/deny`,
      )
      .set("Origin", clientOrigin)
      .send({ reason: "Internal underwriting note" });
    assert.equal(denied.status, 200);
    assert.equal(denied.body.data.status, "denied");
    assert.equal(
      denied.body.data.decisionNote,
      "Internal underwriting note",
    );
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].text.includes("Internal underwriting note"), false);

    const existing = request.agent(app);
    await existing
      .post("/api/auth/register")
      .set("Origin", clientOrigin)
      .send({
        name: "Personal User",
        email: "existing-company-user@example.com",
        password: testPassword,
      });
    const personalWorkflow = await existing
      .post("/api/workflows")
      .set("Origin", clientOrigin)
      .send({ name: "Personal workflow" });
    assert.equal(personalWorkflow.status, 201);
    await CompanyApplication.create({
      companyName: "Existing Account Co",
      contactName: "Personal User",
      email: "existing-company-user@example.com",
      activeEmail: "existing-company-user@example.com",
    });
    const application = await CompanyApplication.findOne({
      email: "existing-company-user@example.com",
    });
    const approval = await admin
      .post(`/api/admin/company-applications/${application.id}/approve`)
      .set("Origin", clientOrigin);
    assert.equal(approval.status, 200);
    const token = sentEmails[1].text.match(/token=([\da-f]{64})/i)?.[1];
    assert.ok(token);

    const unauthenticatedExistingAccount = await request(app)
      .post("/api/company/invitations/accept")
      .set("Origin", clientOrigin)
      .send({ token });
    assert.equal(unauthenticatedExistingAccount.status, 409);
    assert.equal(
      unauthenticatedExistingAccount.body.error.code,
      "ACCOUNT_EXISTS",
    );

    const wrongAccount = await authenticatedAgent(
      "wrong-company-invite-user@example.com",
    );
    const mismatchedAcceptance = await wrongAccount
      .post("/api/company/invitations/accept")
      .set("Origin", clientOrigin)
      .send({ token });
    assert.equal(mismatchedAcceptance.status, 403);
    assert.equal(
      mismatchedAcceptance.body.error.code,
      "INVITATION_EMAIL_MISMATCH",
    );

    const accepted = await existing
      .post("/api/company/invitations/accept")
      .set("Origin", clientOrigin)
      .send({ token });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.user.email, "existing-company-user@example.com");
    assert.equal(await Workflow.countDocuments({ ownerId: accepted.body.data.user.id }), 1);
    assert.equal(
      await User.countDocuments({ email: "existing-company-user@example.com" }),
      1,
    );
  } finally {
    transporter.sendMail = originalSendMail;
    if (originalSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = originalSmtpUser;
    if (originalSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = originalSmtpPass;
  }
  assert.equal(denialSubmission.status, 201);
});

test("rejects duplicate email registration with HTTP 409", async () => {
  await register("duplicate@example.com");
  const response = await register("DUPLICATE@example.com");

  assert.equal(response.status, 409);
});

test("logs in with valid credentials and sets an HTTP-only auth cookie", async () => {
  await register("login@example.com");

  const sentEmails = [];
  const originalSendMail = transporter.sendMail;
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "test-message" };
  };

  try {
    const response = await login("login@example.com");

    assert.equal(response.status, 200);
    assert.equal(response.body.data.email, "login@example.com");
    assert.equal(response.body.data.otpRequired, undefined);
    assert.match(response.headers["set-cookie"][0], /HttpOnly/i);
    assert.equal(Object.hasOwn(response.body.data, "passwordHash"), false);
    assert.equal(sentEmails.length, 0);
  } finally {
    transporter.sendMail = originalSendMail;
  }
});

test("verified login requires its challenge OTP and cannot cross-authenticate users", async () => {
  await register("john@example.com");
  await register("sarah@example.com");
  await User.updateMany({}, { $set: { isEmailVerified: true } });

  const sentEmails = [];
  const originalSendMail = transporter.sendMail;
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "test-message" };
  };

  try {
    const firstJohnLogin = await login("john@example.com");
    const firstJohnOtp = sentEmails[0].text.match(/\b\d{6}\b/)[0];
    const johnLogin = await login("john@example.com");

    assert.equal(johnLogin.status, 200);
    assert.equal(johnLogin.body.data.otpRequired, true);
    assert.equal(johnLogin.headers["set-cookie"], undefined);
    assert.notEqual(johnLogin.body.data.challengeId, firstJohnLogin.body.data.challengeId);
    assert.equal(sentEmails.length, 2);
    assert.match(sentEmails[1].html, /src="cid:workflow-builder-mark"/);
    assert.match(sentEmails[1].html, /align="center" width="600"/);
    assert.match(sentEmails[1].html, /Workflow Builder/);
    assert.equal(sentEmails[1].attachments[0].cid, "workflow-builder-mark");
    assert.equal(sentEmails[1].attachments[0].contentType, "image/png");
    assert.equal(
      sentEmails[1].attachments[0].content.subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
    );

    const invalidatedChallenge = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: firstJohnLogin.body.data.challengeId,
        otp: firstJohnOtp,
      });
    assert.equal(invalidatedChallenge.status, 410);

    const johnOtp = sentEmails[1].text.match(/\b\d{6}\b/)[0];
    const sarahOtp = johnOtp === "789012" ? "789013" : "789012";
    const sarahChallengeId = await createLoginChallenge(
      "sarah@example.com",
      sarahOtp,
    );
    const johnChallenge = await EmailVerification.findOne({
      challengeHash: hashChallengeReference(johnLogin.body.data.challengeId),
      purpose: "login",
    });
    assert.equal(
      johnChallenge.userId.toString(),
      (await User.findOne({ email: "john@example.com" })).id,
    );

    const crossUserAttempt = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: sarahChallengeId,
        otp: johnOtp,
      });
    assert.equal(crossUserAttempt.status, 400);

    const reverseCrossUserAttempt = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: johnLogin.body.data.challengeId,
        otp: sarahOtp,
      });
    assert.equal(reverseCrossUserAttempt.status, 400);

    const sarahVerification = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({ challengeId: sarahChallengeId, otp: sarahOtp });
    assert.equal(sarahVerification.status, 200);
    assert.equal(sarahVerification.body.data.email, "sarah@example.com");

    const johnVerification = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: johnLogin.body.data.challengeId,
        otp: johnOtp,
      });
    assert.equal(johnVerification.status, 200);
    assert.equal(johnVerification.body.data.email, "john@example.com");
    assert.match(johnVerification.headers["set-cookie"][0], /HttpOnly/i);

    const replay = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: johnLogin.body.data.challengeId,
        otp: johnOtp,
      });
    assert.equal(replay.status, 410);
  } finally {
    transporter.sendMail = originalSendMail;
  }
});

test("login OTP enforces attempt limits, expiry, resend cooldown, and code rotation", async () => {
  await register("otp-security@example.com");
  await User.updateOne(
    { email: "otp-security@example.com" },
    { $set: { isEmailVerified: true } },
  );

  const sentEmails = [];
  const originalSendMail = transporter.sendMail;
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "test-message" };
  };

  try {
    const loginResponse = await login("otp-security@example.com");
    const challengeId = loginResponse.body.data.challengeId;
    const initialOtp = sentEmails[0].text.match(/\b\d{6}\b/)[0];
    const incorrectOtp = initialOtp === "000000" ? "000001" : "000000";

    const immediateResend = await request(app)
      .post("/api/auth/verify-login-otp/resend")
      .set("Origin", clientOrigin)
      .send({ challengeId });
    assert.equal(immediateResend.status, 429);

    await EmailVerification.updateOne(
      { challengeHash: hashChallengeReference(challengeId) },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );
    const resend = await request(app)
      .post("/api/auth/verify-login-otp/resend")
      .set("Origin", clientOrigin)
      .send({ challengeId });
    assert.equal(resend.status, 200);
    assert.equal(sentEmails.length, 2);

    const oldOtp = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({ challengeId, otp: initialOtp });
    assert.equal(oldOtp.status, 400);

    const currentOtp = sentEmails[1].text.match(/\b\d{6}\b/)[0];
    const correctCode = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({ challengeId, otp: currentOtp });
    assert.equal(correctCode.status, 200);

    const validOtp = "555555";
    const wrongOtp = "000000";
    const attemptChallengeId = await createLoginChallenge(
      "otp-security@example.com",
      validOtp,
    );
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await request(app)
        .post("/api/auth/verify-login-otp")
        .set("Origin", clientOrigin)
        .send({ challengeId: attemptChallengeId, otp: wrongOtp });
      assert.equal(response.status, attempt === 5 ? 429 : 400);
    }

    const afterLimit = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({ challengeId: attemptChallengeId, otp: validOtp });
    assert.equal(afterLimit.status, 410);

    const expiredChallengeId = await createLoginChallenge(
      "otp-security@example.com",
      "123456",
      { expiresAt: new Date(Date.now() - 60_000) },
    );
    const expired = await request(app)
      .post("/api/auth/verify-login-otp")
      .set("Origin", clientOrigin)
      .send({
        challengeId: expiredChallengeId,
        otp: "123456",
      });
    assert.equal(expired.status, 410);
  } finally {
    transporter.sendMail = originalSendMail;
  }
});

test("verifies and consumes an email OTP while rejecting reuse", async () => {
  await register("verify@example.com");
  const agent = request.agent(app);
  await agent
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "verify@example.com", password: testPassword });
  const user = await User.findOne({ email: "verify@example.com" });
  await EmailVerification.create({
    userId: user._id,
    codeHash: hashOtp("123456"),
    purpose: "email_verification",
    pendingEmail: "verify@example.com",
    expiresAt: getOtpExpiry(),
  });

  const wrong = await agent
    .post("/api/auth/verify-email/confirm")
    .set("Origin", clientOrigin)
    .send({ code: "000000" });
  assert.equal(wrong.status, 400);

  const confirmed = await agent
    .post("/api/auth/verify-email/confirm")
    .set("Origin", clientOrigin)
    .send({ code: "123456" });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.data.isEmailVerified, true);

  const reused = await agent
    .post("/api/auth/verify-email/confirm")
    .set("Origin", clientOrigin)
    .send({ code: "123456" });
  assert.equal(reused.status, 410);
});

test("rejects an incorrect password with HTTP 401", async () => {
  await register("wrong-password@example.com");
  const response = await login(
    "wrong-password@example.com",
    `invalid-${randomBytes(12).toString("hex")}`,
  );

  assert.equal(response.status, 401);
});

test("passwordless login sends a hashed 15-minute link that can be used once", async () => {
  const email = "magic-login@example.com";
  await register(email);
  await User.updateOne({ email }, { $set: { isEmailVerified: true } });

  const previousSmtpUser = process.env.SMTP_USER;
  const previousSmtpPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = "smtp-user@example.com";
  process.env.SMTP_PASS = "smtp-test-password";
  const sentEmails = [];
  const originalSendMail = transporter.sendMail;
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "test-message" };
  };

  try {
    const requestLink = async () =>
      request(app)
        .post("/api/auth/magic-link/request")
        .set("Origin", clientOrigin)
        .send({ email });
    const firstResponse = await requestLink();
    assert.equal(firstResponse.status, 200);
    const firstToken = new URL(
      sentEmails[0].text.match(/https?:\/\/\S+/)[0],
    ).searchParams.get("token");

    const secondResponse = await requestLink();
    assert.equal(secondResponse.status, 200);
    const secondToken = new URL(
      sentEmails[1].text.match(/https?:\/\/\S+/)[0],
    ).searchParams.get("token");
    const user = await User.findOne({ email });
    const storedLink = await MagicLink.findOne({ userId: user._id });
    const now = Date.now();

    assert.equal(sentEmails.length, 2);
    assert.match(sentEmails[1].text, /expires in 15 minutes/i);
    assert.match(sentEmails[1].html, /Sign in to Workflow Builder/);
    assert.equal(
      storedLink.tokenHash,
      createHash("sha256").update(secondToken).digest("hex"),
    );
    assert.notEqual(storedLink.tokenHash, secondToken);
    assert.ok(storedLink.expiresAt.getTime() > now);
    assert.ok(storedLink.expiresAt.getTime() <= now + 15 * 60 * 1000);

    const oldLink = await request(app)
      .post("/api/auth/magic-link/consume")
      .set("Origin", clientOrigin)
      .send({ token: firstToken });
    assert.equal(oldLink.status, 410);

    const agent = request.agent(app);
    const consumed = await agent
      .post("/api/auth/magic-link/consume")
      .set("Origin", clientOrigin)
      .send({ token: secondToken });
    assert.equal(consumed.status, 200);
    assert.equal(consumed.body.data.email, email);
    assert.match(consumed.headers["set-cookie"][0], /HttpOnly/i);
    assert.ok(
      (await MagicLink.findOne({ tokenHash: storedLink.tokenHash })).consumedAt,
    );
    assert.equal((await agent.get("/api/auth/me")).status, 200);

    const replay = await request(app)
      .post("/api/auth/magic-link/consume")
      .set("Origin", clientOrigin)
      .send({ token: secondToken });
    assert.equal(replay.status, 410);

    await requestLink();
    const expiredToken = new URL(
      sentEmails[2].text.match(/https?:\/\/\S+/)[0],
    ).searchParams.get("token");
    await MagicLink.updateOne(
      { userId: user._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    const expired = await request(app)
      .post("/api/auth/magic-link/consume")
      .set("Origin", clientOrigin)
      .send({ token: expiredToken });
    assert.equal(expired.status, 410);
  } finally {
    transporter.sendMail = originalSendMail;
    if (previousSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = previousSmtpUser;
    if (previousSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = previousSmtpPass;
  }
});

test("passwordless login reports unknown users and rejects unverified accounts", async () => {
  await register("unverified-magic@example.com");
  const unverifiedResponse = await request(app)
    .post("/api/auth/magic-link/request")
    .set("Origin", clientOrigin)
    .send({ email: "unverified-magic@example.com" });
  const unknownResponse = await request(app)
    .post("/api/auth/magic-link/request")
    .set("Origin", clientOrigin)
    .send({ email: "unknown-magic@example.com" });

  assert.equal(unverifiedResponse.status, 403);
  assert.equal(unverifiedResponse.body.error.code, "EMAIL_NOT_VERIFIED");
  assert.equal(unknownResponse.status, 404);
  assert.equal(unknownResponse.body.error.code, "USER_NOT_FOUND");
  assert.match(unknownResponse.body.error.message, /No account exists/);
  assert.equal(await MagicLink.countDocuments(), 0);
});

test("password reset emails a hashed token and revokes existing sessions", async () => {
  const email = "reset-password@example.com";
  const agent = request.agent(app);
  await agent
    .post("/api/auth/register")
    .set("Origin", clientOrigin)
    .send({ name: "Reset User", email, password: testPassword });

  const previousSmtpUser = process.env.SMTP_USER;
  const previousSmtpPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = "smtp-user@example.com";
  process.env.SMTP_PASS = "smtp-test-password";
  const sentEmails = [];
  const originalSendMail = transporter.sendMail;
  transporter.sendMail = async (message) => {
    sentEmails.push(message);
    return { messageId: "test-message" };
  };

  try {
    const requestResponse = await request(app)
      .post("/api/auth/password-reset/request")
      .set("Origin", clientOrigin)
      .send({ email });

    assert.equal(requestResponse.status, 200);
    assert.equal(requestResponse.body.data.sent, true);
    assert.equal(requestResponse.body.data.message, "Password reset link sent.");
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].html, /src="cid:workflow-builder-mark"/);
    assert.match(sentEmails[0].html, /align="center" width="600"/);
    assert.match(sentEmails[0].html, /Reset password/);
    assert.equal(sentEmails[0].attachments[0].cid, "workflow-builder-mark");
    assert.equal(sentEmails[0].attachments[0].contentType, "image/png");
    const resetUrl = new URL(sentEmails[0].text.match(/https?:\/\/\S+/)[0]);
    const token = resetUrl.searchParams.get("token");
    const user = await User.findOne({ email });
    const storedReset = await PasswordReset.findOne({ userId: user._id });
    assert.equal(
      storedReset.tokenHash,
      createHash("sha256").update(token).digest("hex"),
    );
    assert.notEqual(storedReset.tokenHash, token);
    assert.ok(storedReset.expiresAt > new Date());

    const newPassword = `New-${randomBytes(16).toString("hex")}`;
    const resetResponse = await request(app)
      .post("/api/auth/password-reset/confirm")
      .set("Origin", clientOrigin)
      .send({ token, password: newPassword });

    assert.equal(resetResponse.status, 200);
    assert.match(resetResponse.headers["set-cookie"][0], /Expires=Thu, 01 Jan 1970/i);
    assert.ok((await PasswordReset.findOne({ tokenHash: storedReset.tokenHash })).consumedAt);
    assert.equal((await agent.get("/api/auth/me")).status, 401);
    assert.equal((await login(email)).status, 401);
    assert.equal((await login(email, newPassword)).status, 200);

    const reused = await request(app)
      .post("/api/auth/password-reset/confirm")
      .set("Origin", clientOrigin)
      .send({ token, password: newPassword });
    assert.equal(reused.status, 410);

    await request(app)
      .post("/api/auth/password-reset/request")
      .set("Origin", clientOrigin)
      .send({ email });
    const expiredReset = await PasswordReset.findOne({ userId: user._id });
    expiredReset.expiresAt = new Date(Date.now() - 1000);
    await expiredReset.save();
    const expired = await request(app)
      .post("/api/auth/password-reset/confirm")
      .set("Origin", clientOrigin)
      .send({
        token: new URL(
          sentEmails[1].text.match(/https?:\/\/\S+/)[0],
        ).searchParams.get("token"),
        password: newPassword,
      });
    assert.equal(expired.status, 410);
  } finally {
    transporter.sendMail = originalSendMail;
    if (previousSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = previousSmtpUser;
    if (previousSmtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = previousSmtpPass;
  }
});

test("password reset requests report when an email has no account", async () => {
  const response = await request(app)
    .post("/api/auth/password-reset/request")
    .set("Origin", clientOrigin)
    .send({ email: "unknown-reset@example.com" });

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, "USER_NOT_FOUND");
  assert.match(response.body.error.message, /No account exists/);
  assert.equal(await PasswordReset.countDocuments(), 0);
});

test("rejects unauthenticated access to protected routes", async () => {
  const response = await request(app)
    .get("/api/auth/me")
    .set("Origin", clientOrigin);

  assert.equal(response.status, 401);
});

test("rejects unauthenticated email verification requests", async () => {
  const response = await request(app)
    .post("/api/auth/verify-email/request")
    .set("Origin", clientOrigin)
    .send({ email: "person@example.com" });

  assert.equal(response.status, 401);
});

test("health endpoint verifies MongoDB connectivity", async () => {
  const response = await request(app).get("/api/health");

  assert.equal(response.status, 200);
  assert.equal(response.body.database, "connected");
});

test("rejects state-changing requests from a different origin", async () => {
  const response = await request(app)
    .post("/api/auth/login")
    .set("Origin", "https://untrusted.example")
    .send({ email: "someone@example.com", password: "password" });

  assert.equal(response.status, 403);
});

test("allows authenticated access and clears the cookie on logout", async () => {
  await register("authenticated@example.com");
  const agent = request.agent(app);
  const loginResponse = await agent
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "authenticated@example.com", password: testPassword });
  assert.equal(loginResponse.status, 200);

  const meResponse = await agent.get("/api/auth/me");
  assert.equal(meResponse.status, 200);
  assert.equal(meResponse.body.data.email, "authenticated@example.com");

  const logoutResponse = await agent
    .post("/api/auth/logout")
    .set("Origin", clientOrigin);
  assert.equal(logoutResponse.status, 200);
  assert.match(
    logoutResponse.headers["set-cookie"][0],
    /Expires=Thu, 01 Jan 1970/i,
  );
});

test("creates and lists only owned workflows and hides another user's workflow", async () => {
  await register("owner@example.com", "Owner");
  await register("other@example.com", "Other");

  const owner = request.agent(app);
  const other = request.agent(app);

  const ownerLogin = await owner
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "owner@example.com", password: testPassword });
  const otherLogin = await other
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "other@example.com", password: testPassword });
  assert.equal(ownerLogin.status, 200);
  assert.equal(otherLogin.status, 200);

  const createResponse = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Owner workflow" });

  assert.equal(createResponse.status, 201);
  assert.equal(createResponse.body.data.ownerId.toString().length, 24);
  assert.equal(createResponse.body.data.active, false);
  assert.deepEqual(createResponse.body.data.nodes, []);
  assert.deepEqual(createResponse.body.data.edges, []);

  const ownerList = await owner.get("/api/workflows");
  assert.equal(ownerList.status, 200);
  assert.equal(ownerList.body.data.length, 1);

  const ownerCanRead = await owner.get(
    `/api/workflows/${createResponse.body.data._id}`,
  );
  assert.equal(ownerCanRead.status, 200);

  const otherCannotRead = await other.get(
    `/api/workflows/${createResponse.body.data._id}`,
  );
  assert.equal(otherCannotRead.status, 404);
});

test("updates and deletes workflows only for their owner", async () => {
  await register("workflow-owner@example.com", "Owner");
  await register("workflow-other@example.com", "Other");

  const owner = request.agent(app);
  const other = request.agent(app);
  const ownerLogin = await owner
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "workflow-owner@example.com", password: testPassword });
  const otherLogin = await other
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "workflow-other@example.com", password: testPassword });
  assert.equal(ownerLogin.status, 200);
  assert.equal(otherLogin.status, 200);

  const createResponse = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Original workflow", description: "Original description" });
  const workflowId = createResponse.body.data._id;

  assert.equal(createResponse.status, 201);

  const invalidUpdate = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({ name: " " });
  assert.equal(invalidUpdate.status, 400);

  const otherCannotUpdate = await other
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({ name: "Changed by another user" });
  assert.equal(otherCannotUpdate.status, 404);

  const otherCannotDelete = await other
    .delete(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin);
  assert.equal(otherCannotDelete.status, 404);

  const updateResponse = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({ name: "Updated workflow" });
  assert.equal(updateResponse.status, 200);
  assert.equal(updateResponse.body.data.name, "Updated workflow");
  assert.equal(updateResponse.body.data.description, "Original description");

  const graph = {
    nodes: [
      {
        id: "trigger-node",
        type: "trigger",
        position: { x: 120, y: 80 },
        data: { label: "Start" },
      },
      {
        id: "action-node",
        type: "action",
        position: { x: 120, y: 220 },
        data: { label: "Notify", config: { actionType: "email" } },
      },
    ],
    edges: [
      {
        id: "trigger-to-action",
        source: "trigger-node",
        target: "action-node",
      },
    ],
  };
  const graphSaveResponse = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send(graph);
  assert.equal(graphSaveResponse.status, 200);
  assert.deepEqual(graphSaveResponse.body.data.nodes, graph.nodes);
  assert.deepEqual(graphSaveResponse.body.data.edges, graph.edges);
  assert.equal(graphSaveResponse.body.data.name, "Updated workflow");
  assert.equal(graphSaveResponse.body.data.description, "Original description");

  const execution = await Execution.create({
    workflowId,
    ownerId: (await User.findOne({ email: "workflow-owner@example.com" }))._id,
    triggerType: "manual",
    snapshot: {
      name: graphSaveResponse.body.data.name,
      nodes: graphSaveResponse.body.data.nodes,
      edges: graphSaveResponse.body.data.edges,
    },
  });
  const deleteResponse = await owner
    .delete(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin);
  assert.equal(deleteResponse.status, 204);
  assert.ok(await Execution.findById(execution._id));

  const ownerCannotReadDeleted = await owner.get(
    `/api/workflows/${workflowId}`,
  );
  assert.equal(ownerCannotReadDeleted.status, 404);
});

test("workflow activation and webhook credentials are owner-scoped and revocable", async () => {
  const owner = await authenticatedAgent("webhook-owner@example.com");
  const other = await authenticatedAgent("webhook-other@example.com");
  const firstCreated = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "First webhook workflow" });
  const secondCreated = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Second webhook workflow" });
  const firstId = firstCreated.body.data._id;
  const secondId = secondCreated.body.data._id;

  assert.equal(firstCreated.body.data.active, false);
  assert.equal(secondCreated.body.data.active, false);

  for (const [method, path, body] of [
    ["patch", "/api/workflows/not-an-object-id/activation", { active: true }],
    ["post", "/api/workflows/not-an-object-id/webhook", {}],
    ["delete", "/api/workflows/not-an-object-id/webhook", undefined],
  ]) {
    let response = owner[method](path).set("Origin", clientOrigin);
    if (body !== undefined) {
      response = response.send(body);
    }
    assert.equal((await response).status, 404);
  }

  const missingCredential = await owner
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(missingCredential.status, 409);

  for (const invalidHash of [
    null,
    "",
    "not-a-hash",
    "g".repeat(64),
    "a".repeat(64) + "\n",
  ]) {
    await Workflow.updateOne(
      { _id: firstId },
      { $set: { webhookTokenHash: invalidHash } },
    );
    const invalidCredential = await owner
      .patch(`/api/workflows/${firstId}/activation`)
      .set("Origin", clientOrigin)
      .send({ active: true });
    assert.equal(invalidCredential.status, 409);
    assert.equal((await Workflow.findById(firstId)).active, false);
  }
  await Workflow.updateOne(
    { _id: firstId },
    { $unset: { webhookTokenHash: 1 } },
  );

  for (const body of [{ active: "true" }, { active: true, extra: true }]) {
    const invalidBody = await owner
      .patch(`/api/workflows/${firstId}/activation`)
      .set("Origin", clientOrigin)
      .send(body);
    assert.equal(invalidBody.status, 400);
  }
  const unexpectedCredentialBody = await owner
    .post(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin)
    .send({ credential: "caller-chosen" });
  assert.equal(unexpectedCredentialBody.status, 400);

  const firstProvision = await owner
    .post(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin)
    .send({});
  const secondProvision = await owner
    .post(`/api/workflows/${secondId}/webhook`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(firstProvision.status, 200);
  assert.equal(secondProvision.status, 200);
  const firstCredential = firstProvision.body.data.credential;
  const secondCredential = secondProvision.body.data.credential;
  assert.deepEqual(Object.keys(firstProvision.body.data), ["credential"]);
  assert.match(firstCredential, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(firstCredential, "base64url").length, 32);
  assert.notEqual(firstCredential, secondCredential);

  const firstHash = createHash("sha256").update(firstCredential).digest("hex");
  const secondHash = createHash("sha256").update(secondCredential).digest("hex");
  const storedFirst = await Workflow.findById(firstId).select(
    "+webhookTokenHash",
  );
  const storedSecond = await Workflow.findById(secondId).select(
    "+webhookTokenHash",
  );
  assert.equal(storedFirst.webhookTokenHash, firstHash);
  assert.equal(storedSecond.webhookTokenHash, secondHash);
  assert.notEqual(storedFirst.webhookTokenHash, firstCredential);

  const otherCannotRotate = await other
    .post(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin)
    .send({});
  const otherCannotRevoke = await other
    .delete(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin);
  assert.equal(otherCannotRotate.status, 404);
  assert.equal(otherCannotRevoke.status, 404);
  assert.equal(
    (await Workflow.findById(firstId).select("+webhookTokenHash"))
      .webhookTokenHash,
    firstHash,
  );

  const assertCredentialHidden = (response) => {
    const serialized = JSON.stringify(response.body);
    assert.equal(serialized.includes(firstCredential), false);
    assert.equal(serialized.includes(secondCredential), false);
    assert.equal(serialized.includes(firstHash), false);
    assert.equal(serialized.includes(secondHash), false);
  };
  assertCredentialHidden(
    await owner.get(`/api/workflows/${firstId}`).set("Origin", clientOrigin),
  );
  assertCredentialHidden(
    await owner.get("/api/workflows").set("Origin", clientOrigin),
  );
  assertCredentialHidden(
    await owner
      .patch(`/api/workflows/${firstId}`)
      .set("Origin", clientOrigin)
      .send({ name: "Updated webhook workflow" }),
  );

  const otherCannotActivate = await other
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(otherCannotActivate.status, 404);

  const activated = await owner
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.data.active, true);
  assertCredentialHidden(activated);

  const otherCannotDeactivate = await other
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: false });
  assert.equal(otherCannotDeactivate.status, 404);
  assert.equal((await Workflow.findById(firstId)).active, true);

  const deactivated = await owner
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: false });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.data.active, false);

  const rotated = await owner
    .post(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin)
    .send({});
  const rotatedCredential = rotated.body.data.credential;
  const rotatedHash = createHash("sha256")
    .update(rotatedCredential)
    .digest("hex");
  assert.notEqual(rotatedCredential, firstCredential);
  assert.equal(await Workflow.exists({ webhookTokenHash: firstHash }), null);
  assert.equal(
    (await Workflow.findById(firstId).select("+webhookTokenHash"))
      .webhookTokenHash,
    rotatedHash,
  );

  const activatedBeforeRevoke = await owner
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(activatedBeforeRevoke.body.data.active, true);
  const revoked = await owner
    .delete(`/api/workflows/${firstId}/webhook`)
    .set("Origin", clientOrigin);
  assert.equal(revoked.status, 204);
  const revokedWorkflow = await Workflow.findById(firstId).select(
    "+webhookTokenHash",
  );
  assert.equal(revokedWorkflow.webhookTokenHash, undefined);
  assert.equal(revokedWorkflow.active, false);
  assert.equal(await Workflow.exists({ webhookTokenHash: rotatedHash }), null);
  assert.equal(await Workflow.exists({ webhookTokenHash: firstHash }), null);

  const activationAfterRevoke = await owner
    .patch(`/api/workflows/${firstId}/activation`)
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(activationAfterRevoke.status, 409);
});

test("manual execution runs an owned workflow and persists its results", async () => {
  const owner = await authenticatedAgent("manual-owner@example.com");
  const user = await User.findOne({ email: "manual-owner@example.com" });
  const workflow = await Workflow.create({
    ownerId: user._id,
    name: "Manual execution",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "webhook" } },
      },
      {
        id: "delay",
        type: "action",
        data: { config: { actionType: "delay", duration: 0, unit: "milliseconds" } },
      },
    ],
    edges: [{ id: "start-delay", source: "trigger", target: "delay" }],
  });

  const response = await owner
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin)
    .send({
      customer: { name: "Riley" },
      apiToken: "private-manual-token",
      metadata: [
        {
          nested: [
            { "X-ApiSecret": "private-custom-api-secret" },
            { "X-SignatureKey": "private-signature-key" },
          ],
        },
      ],
    });

  assert.equal(response.status, 200);
  assert.equal(response.body.data.status, "Success");
  assert.equal(response.body.data.triggerType, "manual");
  assert.deepEqual(response.body.data.result.delay, { delayedMs: 0 });
  assert.deepEqual(
    response.body.data.nodeLogs.map(({ nodeId, status }) => [nodeId, status]),
    [["trigger", "success"], ["delay", "success"]],
  );
  const responseJson = JSON.stringify(response.body);
  for (const secret of [
    "private-manual-token",
    "private-custom-api-secret",
    "private-signature-key",
  ]) {
    assert.equal(responseJson.includes(secret), false);
  }

  const execution = await Execution.findById(response.body.data.executionId);
  assert.ok(execution);
  assert.equal(execution.workflowId.toString(), workflow.id);
  assert.equal(execution.ownerId.toString(), user.id);
  assert.equal(execution.triggerType, "manual");
  assert.equal(execution.status, "Success");
  assert.deepEqual(execution.result.delay, { delayedMs: 0 });
  assert.deepEqual(execution.input, {
    customer: { name: "Riley" },
    apiToken: "[REDACTED]",
    metadata: [
      {
        nested: [
          { "X-ApiSecret": "[REDACTED]" },
          { "X-SignatureKey": "[REDACTED]" },
        ],
      },
    ],
  });
  assert.equal(execution.snapshot.nodes.length, 2);
  const persistedJson = JSON.stringify(execution);
  assert.equal(persistedJson.includes("private-custom-api-secret"), false);
  assert.equal(persistedJson.includes("private-signature-key"), false);

  await Workflow.updateOne(
    { _id: workflow._id },
    { $set: { name: "Edited workflow", nodes: [] } },
  );
  const unchangedExecution = await Execution.findById(execution._id);
  assert.equal(unchangedExecution.snapshot.name, "Manual execution");
  assert.equal(unchangedExecution.snapshot.nodes.length, 2);
});

test("manual execution validates workflow IDs, existence, and ownership", async () => {
  const owner = await authenticatedAgent("manual-workflow-owner@example.com");
  const other = await authenticatedAgent("manual-workflow-other@example.com");
  const user = await User.findOne({ email: "manual-workflow-owner@example.com" });
  const workflow = await Workflow.create({
    ownerId: user._id,
    name: "Owned workflow",
    nodes: [],
    edges: [],
  });

  const invalidId = await owner
    .post("/api/workflows/not-an-object-id/execute")
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(invalidId.status, 404);

  const missing = await owner
    .post(`/api/workflows/${new mongoose.Types.ObjectId()}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(missing.status, 404);

  const notOwner = await other
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(notOwner.status, 404);
  assert.equal(await Execution.countDocuments({ workflowId: workflow._id }), 0);

  const unauthenticated = await request(app)
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(unauthenticated.status, 401);
});

test("manual execution rejects invalid JSON payload shapes", async () => {
  const owner = await authenticatedAgent("manual-payload-owner@example.com");
  const user = await User.findOne({ email: "manual-payload-owner@example.com" });
  const workflow = await Workflow.create({
    ownerId: user._id,
    name: "Manual payload",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "manual" } },
      },
    ],
    edges: [],
  });

  for (const payload of [[], null, "not-an-object"]) {
    const response = await owner
      .post(`/api/workflows/${workflow.id}/execute`)
      .set("Origin", clientOrigin)
      .set("Content-Type", "application/json")
      .send(JSON.stringify(payload));
    assert.equal(response.status, 400);
    assert.equal(typeof response.body.error.code, "string");
  }
  assert.equal(await Execution.countDocuments({ workflowId: workflow._id }), 0);
});

test("manual execution allows an empty body and rejects non-JSON bodies", async () => {
  const owner = await authenticatedAgent("manual-content-type-owner@example.com");
  const user = await User.findOne({
    email: "manual-content-type-owner@example.com",
  });
  const workflow = await Workflow.create({
    ownerId: user._id,
    name: "Optional payload",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "manual" } },
      },
    ],
    edges: [],
  });

  const emptyBody = await owner
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin);
  assert.equal(emptyBody.status, 200);
  assert.equal(emptyBody.body.data.status, "Success");
  const execution = await Execution.findById(emptyBody.body.data.executionId);
  assert.deepEqual(execution.input, {});

  const unsupportedBody = await owner
    .post(`/api/workflows/${workflow.id}/execute`)
    .set("Origin", clientOrigin)
    .set("Content-Type", "text/plain")
    .send("payload is not JSON");
  assert.equal(unsupportedBody.status, 400);
  assert.deepEqual(unsupportedBody.body.error, {
    code: "INVALID_REQUEST_CONTENT_TYPE",
    message: "Request body must be JSON",
  });
  assert.equal(await Execution.countDocuments({ workflowId: workflow._id }), 1);
});

test("manual execution persists invalid graphs and failed actions as Failed", async () => {
  const owner = await authenticatedAgent("manual-failures-owner@example.com");
  const user = await User.findOne({ email: "manual-failures-owner@example.com" });
  const invalidGraph = await Workflow.create({
    ownerId: user._id,
    name: "Invalid graph",
    nodes: [],
    edges: [],
  });
  const failedAction = await Workflow.create({
    ownerId: user._id,
    name: "Failed action",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "manual" } },
      },
      {
        id: "fail",
        type: "action",
        data: { config: { actionType: "not-registered" } },
      },
    ],
    edges: [{ id: "start-fail", source: "trigger", target: "fail" }],
  });

  const invalidResponse = await owner
    .post(`/api/workflows/${invalidGraph.id}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(invalidResponse.status, 200);
  assert.equal(invalidResponse.body.data.status, "Failed");
  assert.equal(invalidResponse.body.data.error.code, "INVALID_WORKFLOW_GRAPH");
  const invalidRecord = await Execution.findById(
    invalidResponse.body.data.executionId,
  );
  assert.equal(invalidRecord.status, "Failed");
  assert.equal(invalidRecord.ownerId.toString(), user.id);
  assert.equal(invalidRecord.snapshot.name, "Invalid graph");

  const failedResponse = await owner
    .post(`/api/workflows/${failedAction.id}/execute`)
    .set("Origin", clientOrigin)
    .send({});
  assert.equal(failedResponse.status, 200);
  assert.equal(failedResponse.body.data.status, "Failed");
  assert.equal(failedResponse.body.data.error.nodeId, "fail");
  assert.equal(
    failedResponse.body.data.error.code,
    "ACTION_HANDLER_NOT_REGISTERED",
  );
  assert.equal(
    failedResponse.body.data.nodeLogs.find(({ nodeId }) => nodeId === "fail")
      .status,
    "failed",
  );
  const failedRecord = await Execution.findById(
    failedResponse.body.data.executionId,
  );
  assert.equal(failedRecord.status, "Failed");
  assert.equal(failedRecord.ownerId.toString(), user.id);
  assert.equal(failedRecord.error.code, "ACTION_HANDLER_NOT_REGISTERED");
});

test("creates multiple independent schedules and enforces schedule ownership", async () => {
  await register("schedule-owner@example.com", "Owner");
  await register("schedule-other@example.com", "Other");

  const owner = request.agent(app);
  const other = request.agent(app);
  await owner
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "schedule-owner@example.com", password: testPassword });
  await other
    .post("/api/auth/login")
    .set("Origin", clientOrigin)
    .send({ email: "schedule-other@example.com", password: testPassword });

  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Scheduled workflow" });
  const workflowId = workflow.body.data._id;
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  await saveScheduleWorkflowGraph(owner, workflowId);

  const oneTime = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "oneTime",
      timezone: "America/New_York",
      oneTimeAt: future,
    });
  assert.equal(oneTime.status, 201);
  assert.equal(oneTime.body.data.active, false);
  assert.equal(oneTime.body.data.ownerId, oneTime.body.data.ownerId);

  const interval = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      active: true,
      type: "interval",
      timezone: "UTC",
      intervalMinutes: 15,
      startAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
  assert.equal(interval.status, 201);

  const daily = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({ type: "daily", timezone: "UTC", time: "09:00" });
  const weekly = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({ type: "weekly", timezone: "UTC", weekdays: [1], time: "09:00" });
  assert.equal(daily.status, 201);
  assert.equal(weekly.status, 201);
  await Schedule.updateOne(
    { _id: oneTime.body.data._id },
    { $set: { status: "cancelled", active: false } },
  );

  const list = await owner.get(
    `/api/workflows/${workflowId}/schedules?page=1&limit=3`,
  );
  assert.equal(list.status, 200);
  assert.equal(list.body.data.schedules.length, 3);
  assert.deepEqual(
    list.body.data.schedules.map((schedule) => schedule._id),
    [weekly.body.data._id, daily.body.data._id, interval.body.data._id],
  );
  assert.equal(list.body.data.pagination.hasNextPage, true);
  const legacyList = await owner.get(`/api/workflows/${workflowId}/schedules`);
  assert.equal(legacyList.body.data.length, 4);
  const nextPage = await owner.get(
    `/api/workflows/${workflowId}/schedules?page=2&limit=3`,
  );
  assert.deepEqual(
    nextPage.body.data.schedules.map((schedule) => schedule._id),
    [oneTime.body.data._id],
  );
  assert.equal(nextPage.body.data.pagination.hasNextPage, false);
  assert.equal(
    await Schedule.countDocuments({ workflowId, ownerId: await User.findOne({ email: "schedule-owner@example.com" }).then((user) => user._id) }),
    4,
  );

  assert.equal(
    (
      await other.get(
        `/api/workflows/${workflowId}/schedules/${oneTime.body.data._id}`,
      )
    ).status,
    404,
  );
});

test("updates activates and deletes schedules independently of workflow activation", async () => {
  const owner = await authenticatedAgent("schedule-lifecycle@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Lifecycle workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);

  const created = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "daily",
      timezone: "America/New_York",
      time: "09:30",
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.active, false);
  assert.equal(workflow.body.data.active, false);

  const activated = await owner
    .patch(
      `/api/workflows/${workflowId}/schedules/${created.body.data._id}/activation`,
    )
    .set("Origin", clientOrigin)
    .send({ active: true });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.data.active, true);

  const updated = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${created.body.data._id}`)
    .set("Origin", clientOrigin)
    .send({ time: "10:45", name: "Morning run" });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.time, "10:45");
  assert.equal(updated.body.data.name, "Morning run");
  assert.equal(updated.body.data.active, true);

  const cancelled = await owner
    .post(`/api/workflows/${workflowId}/schedules/${created.body.data._id}/cancel`)
    .set("Origin", clientOrigin);
  assert.equal(cancelled.status, 204);
  const cancelledRecord = await Schedule.findById(created.body.data._id);
  assert.equal(cancelledRecord.status, "cancelled");
  assert.equal(cancelledRecord.active, false);
  const deleted = await owner
    .delete(`/api/workflows/${workflowId}/schedules/${created.body.data._id}`)
    .set("Origin", clientOrigin);
  assert.equal(deleted.status, 204);
  assert.equal(await Schedule.findById(created.body.data._id), null);
});

test("schedule lifecycle actions are idempotent and terminal schedules are immutable", async () => {
  const owner = await authenticatedAgent("schedule-terminal-state@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Terminal state workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);

  const paused = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({ type: "daily", timezone: "UTC", time: "09:00" });
  assert.equal(paused.status, 201);
  const pausedAgain = await owner
    .post(
      `/api/workflows/${workflowId}/schedules/${paused.body.data._id}/pause`,
    )
    .set("Origin", clientOrigin);
  assert.equal(pausedAgain.status, 200);
  assert.equal(pausedAgain.body.data.status, "paused");

  const resumed = await owner
    .post(
      `/api/workflows/${workflowId}/schedules/${paused.body.data._id}/resume`,
    )
    .set("Origin", clientOrigin);
  assert.equal(resumed.status, 200);
  const resumedAgain = await owner
    .post(
      `/api/workflows/${workflowId}/schedules/${paused.body.data._id}/resume`,
    )
    .set("Origin", clientOrigin);
  assert.equal(resumedAgain.status, 200);
  assert.equal(resumedAgain.body.data.nextRunAt, resumed.body.data.nextRunAt);
  const pausedFromActive = await owner
    .post(
      `/api/workflows/${workflowId}/schedules/${paused.body.data._id}/pause`,
    )
    .set("Origin", clientOrigin);
  assert.equal(pausedFromActive.status, 200);
  assert.equal(pausedFromActive.body.data.status, "paused");

  const cancelledPath = `/api/workflows/${workflowId}/schedules/${paused.body.data._id}`;
  assert.equal(
    (await owner.post(`${cancelledPath}/cancel`).set("Origin", clientOrigin)).status,
    204,
  );
  assert.equal(
    (await owner.post(`${cancelledPath}/cancel`).set("Origin", clientOrigin)).status,
    204,
  );
  const resumeCancelled = await owner
    .post(`${cancelledPath}/resume`)
    .set("Origin", clientOrigin);
  assert.equal(resumeCancelled.status, 409);
  assert.equal(resumeCancelled.body.error.code, "SCHEDULE_IMMUTABLE");
  const editCancelled = await owner
    .patch(cancelledPath)
    .set("Origin", clientOrigin)
    .send({ name: "Must not change" });
  assert.equal(editCancelled.status, 409);

  const unresolvedOccurrence = await ScheduledOccurrence.create({
    scheduleId: paused.body.data._id,
    ownerId: paused.body.data.ownerId,
    workflowId,
    intendedAt: paused.body.data.nextRunAt,
    uniqueKey: `${paused.body.data._id}:${Date.now()}`,
    scheduleVersion: paused.body.data.version,
    status: "running",
  });
  const blockedDelete = await owner
    .delete(cancelledPath)
    .set("Origin", clientOrigin);
  assert.equal(blockedDelete.status, 409);
  assert.equal(blockedDelete.body.error.code, "SCHEDULE_IN_USE");
  await ScheduledOccurrence.updateOne(
    { _id: unresolvedOccurrence._id },
    { $set: { status: "completed" } },
  );
  assert.equal(
    (await owner.delete(cancelledPath).set("Origin", clientOrigin)).status,
    204,
  );
  assert.equal(await Schedule.findById(paused.body.data._id), null);

  const completed = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "oneTime",
      timezone: "UTC",
      oneTimeAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
  assert.equal(completed.status, 201);
  const completedRecord = await Schedule.findById(completed.body.data._id);
  completedRecord.status = "completed";
  await completedRecord.save();

  const completedPath = `/api/workflows/${workflowId}/schedules/${completed.body.data._id}`;
  const resumeCompleted = await owner
    .post(`${completedPath}/resume`)
    .set("Origin", clientOrigin);
  assert.equal(resumeCompleted.status, 409);
  const editCompleted = await owner
    .patch(completedPath)
    .set("Origin", clientOrigin)
    .send({ name: "Must not change" });
  assert.equal(editCompleted.status, 409);
  const cancelCompleted = await owner
    .post(`${completedPath}/cancel`)
    .set("Origin", clientOrigin);
  assert.equal(cancelCompleted.status, 409);
  const deleteCompleted = await owner
    .delete(completedPath)
    .set("Origin", clientOrigin);
  assert.equal(deleteCompleted.status, 204);
  assert.equal(await Schedule.findById(completed.body.data._id), null);
});

test("concurrent schedule and workflow claims have one winner", async () => {
  const owner = await authenticatedAgent("scheduler-concurrency@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Concurrent schedule workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({ email: "scheduler-concurrency@example.com" });

  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: new Date(Date.now() - 60_000),
    nextRunAt: new Date(Date.now() - 1_000),
  });

  const claims = await Promise.all([
    claimSchedule(new Date()),
    claimSchedule(new Date()),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(claims.find(Boolean)?.claimToken.length, 64);

  const lockResults = await Promise.all([
    acquireWorkflowLock(workflowId, user._id, "lock-a", new Date()),
    acquireWorkflowLock(workflowId, user._id, "lock-b", new Date()),
  ]);
  assert.equal(lockResults.filter(Boolean).length, 1);

  const winner = lockResults.find(Boolean);
  const staleRelease = await releaseWorkflowLock(winner, "not-the-owner");
  assert.equal(staleRelease, null);
  const staleRenewal = await renewWorkflowLock(
    winner,
    "not-the-owner",
    new Date(),
  );
  assert.equal(staleRenewal, null);
});

test("workflow lock recovery cannot take over a lock renewed after its scan", async () => {
  const workerNow = new Date();
  const recoveryNow = new Date(workerNow.getTime() + 2_000);
  const workflowId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const lock = await WorkflowExecutionLock.create({
    workflowId,
    ownerId,
    ownerToken: "renewed-worker-token",
    generation: 1,
    expiresAt: new Date(workerNow.getTime() + 1_000),
  });
  const observedLock = await WorkflowExecutionLock.findOne({
    workflowId,
    expiresAt: { $lte: recoveryNow },
  }).lean();
  assert.ok(observedLock);

  const execution = await Execution.create({
    workflowId,
    ownerId,
    triggerType: "schedule",
    status: "Running",
    lockOwnerToken: lock.ownerToken,
    lockGeneration: lock.generation,
    snapshot: { name: "Protected execution", nodes: [], edges: [] },
  });
  const renewedLock = await renewWorkflowLock(
    observedLock,
    lock.ownerToken,
    workerNow,
  );
  assert.ok(renewedLock);
  assert.ok(renewedLock.expiresAt > recoveryNow);

  const takeover = await takeoverExpiredWorkflowLock(
    observedLock,
    "recovery-token",
    recoveryNow,
  );

  assert.equal(takeover, null);
  const protectedLock = await WorkflowExecutionLock.findOne({ workflowId });
  assert.equal(protectedLock.ownerToken, lock.ownerToken);
  assert.equal(protectedLock.generation, lock.generation);
  assert.equal((await Execution.findById(execution._id)).status, "Running");
});

test("orphaned occurrences recover when no workflow lock exists", async () => {
  const owner = await authenticatedAgent("scheduler-orphan-recovery@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Orphan recovery workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-orphan-recovery@example.com",
  });
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
    claimedBy: "orphan-worker",
    claimToken: "orphan-claim-token",
    leaseExpiresAt: new Date(Date.now() - 30_000),
  });
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt,
    uniqueKey: `${schedule._id}:${intendedAt.toISOString()}`,
    scheduleVersion: schedule.version,
    status: "claimed",
    claimToken: "orphan-claim-token",
    leaseExpiresAt: new Date(Date.now() - 30_000),
  });
  await Schedule.updateOne(
    { _id: schedule._id },
    { $set: { runningOccurrenceId: occurrence._id } },
  );

  await recoverExpiredSchedulerState();

  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "failed",
  );
  const recoveredSchedule = await Schedule.findById(schedule._id);
  assert.equal(recoveredSchedule.runningOccurrenceId, null);
  assert.equal(recoveredSchedule.claimToken, null);
  const recoveryLock = await WorkflowExecutionLock.findOne({ workflowId });
  assert.equal(recoveryLock.ownerToken, null);
});

test("shutdown fences a still-leased scheduled execution", async () => {
  const owner = await authenticatedAgent("scheduler-shutdown-fence@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Shutdown fencing workflow" });
  const workflowId = workflow.body.data._id;
  const user = await User.findOne({
    email: "scheduler-shutdown-fence@example.com",
  });
  const updatedWorkflow = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "schedule" } },
        },
        {
          id: "delay",
          type: "action",
          data: {
            config: { actionType: "delay", duration: 2, unit: "seconds" },
          },
        },
      ],
      edges: [{ id: "trigger-delay", source: "trigger", target: "delay" }],
    });
  assert.equal(updatedWorkflow.status, 200);
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
  });

  const processing = processDueSchedules();
  try {
    let activeCount = 0;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      activeCount = await waitForActiveExecutions(0);
      if (activeCount > 0) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(activeCount, 1);
    let activeExecution;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      activeExecution = await Execution.findOne({ scheduleId: schedule._id });
      if (activeExecution?.actionsStarted) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(activeExecution.actionsStarted, true);

    await markActiveExecutionsUncertain();

    const execution = await Execution.findOne({ scheduleId: schedule._id });
    const occurrence = await ScheduledOccurrence.findOne({
      scheduleId: schedule._id,
    });
    assert.equal(execution.status, "Uncertain");
    assert.equal(occurrence.status, "uncertain");
    const recoveryLock = await WorkflowExecutionLock.findOne({ workflowId });
    assert.notEqual(recoveryLock.ownerToken, null);
    assert.ok(recoveryLock.expiresAt > new Date());
  } finally {
    await processing;
    const recoveryLock = await WorkflowExecutionLock.findOne({ workflowId });
    if (recoveryLock?.ownerToken) {
      await releaseWorkflowLock(recoveryLock, recoveryLock.ownerToken);
    }
  }
});

test("scheduled occurrences stop when the workflow trigger changes", async () => {
  const owner = await authenticatedAgent("scheduler-trigger-change@example.com");
  const user = await User.findOne({
    email: "scheduler-trigger-change@example.com",
  });

  for (const triggerType of ["manual", "webhook"]) {
    const workflow = await owner
      .post("/api/workflows")
      .set("Origin", clientOrigin)
      .send({ name: `Changed trigger ${triggerType}` });
    const workflowId = workflow.body.data._id;
    await saveScheduleWorkflowGraph(owner, workflowId);
    const intendedAt = new Date(Date.now() - 60_000);
    const schedule = await Schedule.create({
      workflowId,
      ownerId: user._id,
      status: "active",
      active: true,
      type: "interval",
      timezone: "UTC",
      intervalMinutes: 15,
      startAt: intendedAt,
      nextRunAt: intendedAt,
    });

    const update = await owner
      .patch(`/api/workflows/${workflowId}`)
      .set("Origin", clientOrigin)
      .send({
        nodes: [
          {
            id: "trigger",
            type: "trigger",
            data: { label: triggerType, config: { triggerType } },
          },
        ],
        edges: [],
      });
    assert.equal(update.status, 200);

    await processDueSchedules();

    const occurrence = await ScheduledOccurrence.findOne({
      scheduleId: schedule._id,
    });
    const pausedSchedule = await Schedule.findById(schedule._id);
    assert.equal(occurrence.status, "failed");
    assert.equal(occurrence.executionId, null);
    assert.equal(pausedSchedule.status, "paused");
    assert.equal(pausedSchedule.active, false);
    assert.equal(pausedSchedule.runningOccurrenceId, null);
    assert.equal(pausedSchedule.claimToken, null);
    await processDueSchedules();
    assert.equal(
      await ScheduledOccurrence.countDocuments({ scheduleId: schedule._id }),
      1,
    );
    assert.equal(
      await Execution.countDocuments({ scheduleId: schedule._id }),
      0,
    );
    assert.equal(
      (await WorkflowExecutionLock.findOne({ workflowId })).ownerToken,
      null,
    );
  }
});

test("startup recovery completes partial invalid-trigger cleanup", async () => {
  const owner = await authenticatedAgent("scheduler-trigger-cleanup@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Trigger cleanup recovery" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-trigger-cleanup@example.com",
  });
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
  });
  await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "manual" } },
        },
      ],
      edges: [],
    });

  const originalUpdateOne = Schedule.updateOne;
  let failPause = true;
  Schedule.updateOne = function (filter, update, ...args) {
    if (failPause && update?.$inc?.version && update?.$set?.pauseReason) {
      failPause = false;
      return Promise.reject(new Error("pause write failed"));
    }
    return originalUpdateOne.call(this, filter, update, ...args);
  };
  try {
    await assert.rejects(processDueSchedules(), /pause write failed/);
  } finally {
    Schedule.updateOne = originalUpdateOne;
  }

  const occurrence = await ScheduledOccurrence.findOne({
    scheduleId: schedule._id,
  });
  assert.equal(occurrence.status, "failed");
  assert.ok(occurrence._id);
  const partialSchedule = await Schedule.findById(schedule._id);
  assert.equal(partialSchedule.runningOccurrenceId.toString(), occurrence._id.toString());

  await recoverExpiredSchedulerState();

  const recoveredSchedule = await Schedule.findById(schedule._id);
  assert.equal(recoveredSchedule.status, "paused");
  assert.equal(recoveredSchedule.runningOccurrenceId, null);
  assert.equal(recoveredSchedule.claimToken, null);
  assert.equal(await Execution.countDocuments({ scheduleId: schedule._id }), 0);
});

test("startup recovery terminalizes invalid triggers after occurrence-write failure", async () => {
  const owner = await authenticatedAgent("scheduler-trigger-terminalize@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Trigger terminalization recovery" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-trigger-terminalize@example.com",
  });
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
  });
  await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "webhook" } },
        },
      ],
      edges: [],
    });

  const originalUpdateOne = ScheduledOccurrence.updateOne;
  let failTerminalization = true;
  ScheduledOccurrence.updateOne = function (filter, update, ...args) {
    if (failTerminalization && update?.$set?.status === "failed") {
      failTerminalization = false;
      return Promise.reject(new Error("occurrence failure write failed"));
    }
    return originalUpdateOne.call(this, filter, update, ...args);
  };
  try {
    await assert.rejects(
      processDueSchedules(),
      /occurrence failure write failed/,
    );
  } finally {
    ScheduledOccurrence.updateOne = originalUpdateOne;
  }

  await recoverExpiredSchedulerState();

  const occurrence = await ScheduledOccurrence.findOne({
    scheduleId: schedule._id,
  });
  const recoveredSchedule = await Schedule.findById(schedule._id);
  assert.equal(occurrence.status, "failed");
  assert.equal(recoveredSchedule.status, "paused");
  assert.equal(recoveredSchedule.runningOccurrenceId, null);
  assert.equal(recoveredSchedule.claimToken, null);
  assert.equal(await Execution.countDocuments({ scheduleId: schedule._id }), 0);
  assert.equal(
    (await WorkflowExecutionLock.findOne({ workflowId })).ownerToken,
    null,
  );
});

test("initial scheduled snapshot is redacted before a crash-window failure", async () => {
  const owner = await authenticatedAgent("scheduler-snapshot-redaction@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Sanitized snapshot" });
  const workflowId = workflow.body.data._id;
  const user = await User.findOne({
    email: "scheduler-snapshot-redaction@example.com",
  });
  const graph = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "schedule" } },
        },
        {
          id: "request",
          type: "action",
          data: {
            config: {
              actionType: "apiRequest",
              headers: {
                Authorization: "Bearer header-secret",
                "X-Trace": "trace-secret",
              },
              apiKey: "api-key-secret",
            },
          },
        },
      ],
      edges: [{ id: "trigger-request", source: "trigger", target: "request" }],
    });
  assert.equal(graph.status, 200);
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
  });

  const originalUpdateOne = ScheduledOccurrence.updateOne;
  ScheduledOccurrence.updateOne = function (filter, update, ...args) {
    if (update?.$set?.executionId) {
      return Promise.reject(new Error("occurrence link write failed"));
    }
    return originalUpdateOne.call(this, filter, update, ...args);
  };
  try {
    await assert.rejects(
      processDueSchedules(),
      /occurrence link write failed/,
    );
  } finally {
    ScheduledOccurrence.updateOne = originalUpdateOne;
  }

  const execution = await Execution.findOne({ scheduleId: schedule._id });
  assert.equal(execution.status, "Running");
  const requestSnapshot = execution.snapshot.nodes.find(
    ({ id }) => id === "request",
  );
  assert.equal(requestSnapshot.data.config.apiKey, "[REDACTED]");
  assert.equal(
    requestSnapshot.data.config.headers.Authorization,
    "[REDACTED]",
  );
  assert.equal(
    requestSnapshot.data.config.headers["X-Trace"],
    "[REDACTED]",
  );
  assert.ok(!JSON.stringify(execution.snapshot).includes("header-secret"));
  assert.ok(!JSON.stringify(execution.snapshot).includes("api-key-secret"));

  const lock = await WorkflowExecutionLock.findOne({ workflowId });
  await releaseWorkflowLock(lock, lock.ownerToken);
});

test("due schedule executes once through the shared engine with full metadata", async () => {
  const owner = await authenticatedAgent("scheduler-integration@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Scheduled engine integration" });
  const workflowId = workflow.body.data._id;
  const user = await User.findOne({
    email: "scheduler-integration@example.com",
  });
  const graph = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "schedule" } },
        },
        {
          id: "delay",
          type: "action",
          data: {
            config: {
              actionType: "delay",
              duration: 0,
              unit: "milliseconds",
            },
          },
        },
      ],
      edges: [{ id: "trigger-delay", source: "trigger", target: "delay" }],
    });
  assert.equal(graph.status, 200);
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "oneTime",
    timezone: "UTC",
    oneTimeAt: intendedAt,
    nextRunAt: intendedAt,
  });

  await processDueSchedules();

  const occurrence = await ScheduledOccurrence.findOne({
    scheduleId: schedule._id,
  });
  const execution = await Execution.findById(occurrence.executionId);
  assert.equal(occurrence.status, "completed");
  assert.equal(execution.status, "Success");
  assert.equal(execution.triggerType, "schedule");
  assert.equal(execution.scheduleId.toString(), schedule._id.toString());
  assert.equal(execution.occurrenceId.toString(), occurrence._id.toString());
  assert.equal(execution.scheduledFor.toISOString(), intendedAt.toISOString());
  assert.deepEqual(
    execution.nodeLogs.map(({ nodeId, status }) => [nodeId, status]),
    [
      ["trigger", "success"],
      ["delay", "success"],
    ],
  );
  assert.equal((await Schedule.findById(schedule._id)).status, "completed");
  assert.equal(
    (await WorkflowExecutionLock.findOne({ workflowId })).ownerToken,
    null,
  );

  await processDueSchedules();
  assert.equal(await Execution.countDocuments({ scheduleId: schedule._id }), 1);
  assert.equal(
    await ScheduledOccurrence.countDocuments({ scheduleId: schedule._id }),
    1,
  );
});

test("persistence failure after an action is recorded as uncertain and not retried", async () => {
  const owner = await authenticatedAgent("scheduler-uncertain-persistence@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Uncertain persistence" });
  const workflowId = workflow.body.data._id;
  const user = await User.findOne({
    email: "scheduler-uncertain-persistence@example.com",
  });
  const graph = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "schedule" } },
        },
        {
          id: "delay",
          type: "action",
          data: {
            config: {
              actionType: "delay",
              duration: 0,
              unit: "milliseconds",
            },
          },
        },
      ],
      edges: [{ id: "trigger-delay", source: "trigger", target: "delay" }],
    });
  assert.equal(graph.status, 200);
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "oneTime",
    timezone: "UTC",
    oneTimeAt: intendedAt,
    nextRunAt: intendedAt,
  });

  const originalUpdateOne = Execution.updateOne;
  let failSuccessWrite = true;
  Execution.updateOne = function (filter, update, ...args) {
    if (failSuccessWrite && update?.$set?.status === "Success") {
      failSuccessWrite = false;
      return Promise.reject(new Error("execution persistence failed"));
    }
    return originalUpdateOne.call(this, filter, update, ...args);
  };
  try {
    await processDueSchedules();
  } finally {
    Execution.updateOne = originalUpdateOne;
  }

  const occurrence = await ScheduledOccurrence.findOne({
    scheduleId: schedule._id,
  });
  const execution = await Execution.findById(occurrence.executionId);
  assert.equal(execution.actionsStarted, true);
  assert.equal(execution.status, "Uncertain");
  assert.equal(execution.error.code, "EXECUTION_OUTCOME_UNKNOWN");
  assert.equal(occurrence.status, "uncertain");
  assert.equal(await waitForActiveExecutions(0), 0);

  await processDueSchedules();
  assert.equal(await Execution.countDocuments({ scheduleId: schedule._id }), 1);
  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "uncertain",
  );
  assert.equal((await Schedule.findById(schedule._id)).status, "completed");
});

test("recovery reconciles occurrence terminalization persistence failures", async () => {
  const owner = await authenticatedAgent("scheduler-terminalization@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Terminalization recovery" });
  const workflowId = workflow.body.data._id;
  const user = await User.findOne({
    email: "scheduler-terminalization@example.com",
  });
  const graph = await owner
    .patch(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin)
    .send({
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "schedule" } },
        },
        {
          id: "delay",
          type: "action",
          data: {
            config: {
              actionType: "delay",
              duration: 0,
              unit: "milliseconds",
            },
          },
        },
      ],
      edges: [{ id: "trigger-delay", source: "trigger", target: "delay" }],
    });
  assert.equal(graph.status, 200);
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "oneTime",
    timezone: "UTC",
    oneTimeAt: intendedAt,
    nextRunAt: intendedAt,
  });

  const originalUpdateOne = ScheduledOccurrence.updateOne;
  let failTerminalization = true;
  ScheduledOccurrence.updateOne = function (filter, update, ...args) {
    if (failTerminalization && update?.$set?.status === "completed") {
      failTerminalization = false;
      return Promise.reject(new Error("occurrence terminalization failed"));
    }
    return originalUpdateOne.call(this, filter, update, ...args);
  };
  try {
    await assert.rejects(
      processDueSchedules(),
      /occurrence terminalization failed/,
    );
  } finally {
    ScheduledOccurrence.updateOne = originalUpdateOne;
  }

  const occurrence = await ScheduledOccurrence.findOne({
    scheduleId: schedule._id,
  });
  assert.equal(
    (await Execution.findById(occurrence.executionId)).status,
    "Success",
  );
  assert.equal(occurrence.status, "running");
  const lock = await WorkflowExecutionLock.findOne({ workflowId });
  await WorkflowExecutionLock.updateOne(
    { _id: lock._id, ownerToken: lock.ownerToken, generation: lock.generation },
    { $set: { expiresAt: new Date(Date.now() - 60_000) } },
  );

  await recoverExpiredSchedulerState();

  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "completed",
  );
  assert.equal((await Schedule.findById(schedule._id)).runningOccurrenceId, null);
  assert.equal(
    (await WorkflowExecutionLock.findOne({ workflowId })).ownerToken,
    null,
  );
  await processDueSchedules();
  assert.equal(await Execution.countDocuments({ scheduleId: schedule._id }), 1);
});

test("workflow lock exposes recovery index", async () => {
  const indexes = await WorkflowExecutionLock.collection.indexes();
  assert.ok(
    indexes.some(
      (index) =>
        index.name === "workflow_lock_recovery" &&
        index.key.ownerToken === 1 &&
        index.key.expiresAt === 1,
    ),
  );
});

test("healthy running execution survives startup recovery", async () => {
  const owner = await authenticatedAgent("scheduler-healthy-recovery@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Healthy recovery workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-healthy-recovery@example.com",
  });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    nextRunAt: new Date(Date.now() - 60_000),
    claimedBy: "live-worker",
    claimToken: "healthy-token",
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });
  schedule.runningOccurrenceId =
    new mongoose.Types.ObjectId();
  await schedule.save();
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt: schedule.nextRunAt,
    uniqueKey: `${schedule._id}:${schedule.nextRunAt.toISOString()}`,
    scheduleVersion: 1,
    status: "running",
    claimToken: "healthy-token",
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  await Schedule.updateOne(
    { _id: schedule._id },
    { $set: { runningOccurrenceId: occurrence._id } },
  );
  const execution = await Execution.create({
    workflowId,
    ownerId: user._id,
    triggerType: "schedule",
    status: "Running",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    scheduledFor: schedule.nextRunAt,
    scheduleTimezone: "UTC",
    scheduleVersion: 1,
    lockOwnerToken: "healthy-token",
    lockGeneration: 1,
    snapshot: { name: "Healthy recovery workflow", nodes: [], edges: [] },
  });
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id },
    { $set: { executionId: execution._id } },
  );
  await WorkflowExecutionLock.create({
    workflowId,
    ownerId: user._id,
    ownerToken: "healthy-token",
    generation: 1,
    expiresAt: new Date(Date.now() + 60_000),
  });

  await recoverExpiredSchedulerState();
  assert.equal((await Execution.findById(execution._id)).status, "Running");
});

test("shutdown state rejects new schedule claims", async () => {
  stopScheduler();
  assert.equal(await claimSchedule(new Date()), null);
  startScheduler();
});

test("schedule edit fences an active execution and occurrence", async () => {
  const owner = await authenticatedAgent("scheduler-edit@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Schedule edit workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({ email: "scheduler-edit@example.com" });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "daily",
    timezone: "UTC",
    time: "09:00",
    nextRunAt: new Date(Date.now() - 60_000),
    claimedBy: "edit-worker",
    claimToken: "edit-token",
  });
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt: schedule.nextRunAt,
    uniqueKey: `${schedule._id}:${schedule.nextRunAt.toISOString()}`,
    scheduleVersion: 1,
    status: "running",
    claimToken: "edit-token",
  });
  await Schedule.updateOne(
    { _id: schedule._id },
    { $set: { runningOccurrenceId: occurrence._id } },
  );
  const execution = await Execution.create({
    workflowId,
    ownerId: user._id,
    triggerType: "schedule",
    status: "Running",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    scheduledFor: schedule.nextRunAt,
    scheduleTimezone: "UTC",
    scheduleVersion: 1,
    actionsStarted: true,
    claimedBy: "edit-worker",
    coordinationEpoch: 0,
    dispatchReservationId: "existing-dispatch",
    lockOwnerToken: "edit-token",
    lockGeneration: 1,
    snapshot: { name: "Schedule edit workflow", nodes: [], edges: [] },
  });
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id },
    { $set: { executionId: execution._id } },
  );
  await WorkflowExecutionLock.create({
    workflowId,
    ownerId: user._id,
    ownerToken: "edit-token",
    generation: 1,
    expiresAt: new Date(Date.now() + 60_000),
  });

  const updated = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${schedule._id}`)
    .set("Origin", clientOrigin)
    .send({ time: "10:00" });
  assert.equal(updated.status, 200);
  assert.equal((await Execution.findById(execution._id)).status, "Uncertain");
  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "uncertain",
  );
  const fencedSchedule = await Schedule.findById(schedule._id);
  assert.equal(fencedSchedule.runningOccurrenceId, null);
  const staleCompletion = await Execution.updateOne(
    {
      _id: execution._id,
      occurrenceId: occurrence._id,
      status: "Running",
      scheduleVersion: 1,
      lockOwnerToken: "edit-token",
      lockGeneration: 1,
    },
    { $set: { status: "Success" } },
  );
  assert.equal(staleCompletion.modifiedCount, 0);
});

test("recurrence edit fences an existing scheduler claim", async () => {
  const owner = await authenticatedAgent("scheduler-claim-edit-race@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Claim edit race" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-claim-edit-race@example.com",
  });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "daily",
    timezone: "UTC",
    time: "09:00",
    nextRunAt: new Date(Date.now() - 60_000),
  });

  const claimed = await claimSchedule(new Date());
  assert.ok(claimed);
  assert.equal(claimed.coordinationEpoch, 1);

  const updated = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${schedule._id}`)
    .set("Origin", clientOrigin)
    .send({ time: "10:00" });

  assert.equal(updated.status, 200);
  const unchanged = await Schedule.findById(schedule._id);
  assert.equal(unchanged.time, "10:00");
  assert.equal(unchanged.claimToken, null);
  assert.equal(unchanged.coordinationEpoch, 2);
});

test("concurrent recurrence edits allow only one winner", async () => {
  const owner = await authenticatedAgent("scheduler-concurrent-edit@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Concurrent recurrence edit" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-concurrent-edit@example.com",
  });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "daily",
    timezone: "UTC",
    time: "09:00",
    nextRunAt: new Date(Date.now() - 60_000),
  });

  const results = await Promise.all([
    owner
      .patch(`/api/workflows/${workflowId}/schedules/${schedule._id}`)
      .set("Origin", clientOrigin)
      .send({ time: "10:00" }),
    owner
      .patch(`/api/workflows/${workflowId}/schedules/${schedule._id}`)
      .set("Origin", clientOrigin)
      .send({ time: "11:00" }),
  ]);

  assert.equal(results.filter(({ status }) => status === 200).length, 1);
  assert.equal(results.filter(({ status }) => status === 409).length, 1);
  const updated = await Schedule.findById(schedule._id);
  assert.equal(updated.version, 2);
  assert.ok(["10:00", "11:00"].includes(updated.time));
});

test("dispatch reservation makes recurrence fencing Uncertain", async () => {
  const owner = await authenticatedAgent("scheduler-dispatch-fence@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Dispatch fence" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-dispatch-fence@example.com",
  });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "daily",
    timezone: "UTC",
    time: "09:00",
    nextRunAt: new Date(Date.now() - 60_000),
    claimedBy: "dispatch-worker",
    claimToken: "dispatch-token",
    coordinationEpoch: 1,
  });
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt: schedule.nextRunAt,
    uniqueKey: `${schedule._id}:${schedule.nextRunAt.toISOString()}`,
    scheduleVersion: 1,
    status: "running",
    claimToken: "dispatch-token",
    claimedBy: "dispatch-worker",
    coordinationEpoch: 1,
  });
  schedule.runningOccurrenceId = occurrence._id;
  schedule.dispatchReservation = {
    reservationId: "dispatch-reservation",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    executionId: null,
    claimToken: "dispatch-token",
    claimedBy: "dispatch-worker",
    scheduleVersion: 1,
    coordinationEpoch: 1,
  };
  await schedule.save();
  const execution = await Execution.create({
    workflowId,
    ownerId: user._id,
    triggerType: "schedule",
    status: "Running",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    scheduledFor: schedule.nextRunAt,
    scheduleTimezone: "UTC",
    scheduleVersion: 1,
    actionsStarted: false,
    claimedBy: "dispatch-worker",
    coordinationEpoch: 1,
    dispatchReservationId: "dispatch-reservation",
    lockOwnerToken: "dispatch-token",
    lockGeneration: 1,
    snapshot: { name: "Dispatch fence", nodes: [], edges: [] },
  });
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id },
    { $set: { executionId: execution._id } },
  );

  const updated = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${schedule._id}`)
    .set("Origin", clientOrigin)
    .send({ time: "10:00" });
  assert.equal(updated.status, 200);

  const fencedExecution = await Execution.findById(execution._id);
  const fencedOccurrence = await ScheduledOccurrence.findById(occurrence._id);
  const fencedSchedule = await Schedule.findById(schedule._id);
  assert.equal(fencedExecution.status, "Uncertain");
  assert.equal(fencedExecution.error.code, "SCHEDULE_EDIT_AFTER_DISPATCH_RESERVATION");
  assert.equal(fencedOccurrence.status, "uncertain");
  assert.equal(fencedSchedule.coordinationState, "idle");
  assert.equal(fencedSchedule.pendingFence.status, "completed");
});

test("pending-fence recovery at pre-execution crash state", async () => {
  const owner = await authenticatedAgent("scheduler-pending-fence@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Pending fence recovery" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-pending-fence@example.com",
  });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "daily",
    timezone: "UTC",
    time: "09:00",
    nextRunAt: new Date(Date.now() - 60_000),
    coordinationState: "fencing",
    claimedBy: null,
    claimToken: null,
  });
  const intendedAt = schedule.nextRunAt;
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt,
    uniqueKey: `${schedule._id}:${intendedAt.toISOString()}`,
    scheduleVersion: 1,
    status: "claimed",
    claimToken: "crashed-claim",
    claimedBy: "crashed-worker",
    coordinationEpoch: 1,
  });
  schedule.pendingFence = {
    fenceId: "pending-fence",
    status: "pending",
    scheduleVersion: 1,
    coordinationEpoch: 1,
    claimToken: "crashed-claim",
    claimedBy: "crashed-worker",
    occurrenceId: occurrence._id,
    executionId: null,
    lockGeneration: null,
    dispatchReservation: null,
  };
  await schedule.save();

  await recoverExpiredSchedulerState();

  const recoveredSchedule = await Schedule.findById(schedule._id);
  const recoveredOccurrence = await ScheduledOccurrence.findById(occurrence._id);
  assert.equal(recoveredSchedule.coordinationState, "idle");
  assert.equal(recoveredSchedule.pendingFence.status, "completed");
  assert.equal(recoveredOccurrence.status, "failed");
  assert.equal(recoveredSchedule.runningOccurrenceId, null);
});

test("expired ownership recovery marks running executions uncertain", async () => {
  const owner = await authenticatedAgent("scheduler-recovery@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Recovery workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({ email: "scheduler-recovery@example.com" });
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    nextRunAt: new Date(Date.now() - 60_000),
    claimedBy: "crashed-worker",
    claimToken: "expired-token",
    claimedAt: new Date(Date.now() - 120_000),
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt: schedule.nextRunAt,
    uniqueKey: `${schedule._id}:${schedule.nextRunAt.toISOString()}`,
    scheduleVersion: 1,
    status: "running",
    claimToken: "expired-token",
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  await Schedule.updateOne(
    { _id: schedule._id },
    { $set: { runningOccurrenceId: occurrence._id } },
  );
  const execution = await Execution.create({
    workflowId,
    ownerId: user._id,
    triggerType: "schedule",
    status: "Running",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    scheduledFor: schedule.nextRunAt,
    scheduleTimezone: "UTC",
    scheduleVersion: 1,
    actionsStarted: true,
    lockOwnerToken: "expired-token",
    lockGeneration: 1,
    snapshot: { name: "Recovery workflow", nodes: [], edges: [] },
  });
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id },
    { $set: { executionId: execution._id } },
  );
  await WorkflowExecutionLock.create({
    workflowId,
    ownerId: user._id,
    ownerToken: "expired-token",
    generation: 1,
    expiresAt: new Date(Date.now() - 60_000),
  });

  const { recoverExpiredSchedulerState } =
    await import("../src/services/scheduler.service.js");
  await recoverExpiredSchedulerState();

  assert.equal((await Execution.findById(execution._id)).status, "Uncertain");
  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "uncertain",
  );
  assert.equal((await Schedule.findById(schedule._id)).runningOccurrenceId, null);
  const lock = await WorkflowExecutionLock.findOne({ workflowId });
  assert.notEqual(lock.ownerToken, null);
  assert.ok(lock.expiresAt > new Date());
  await releaseWorkflowLock(lock, lock.ownerToken);
});

test("concurrent recovery workers fence and terminalize one expired execution", async () => {
  const owner = await authenticatedAgent("scheduler-concurrent-recovery@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Concurrent recovery" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-concurrent-recovery@example.com",
  });
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
    claimToken: "concurrent-expired-token",
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  const occurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt,
    uniqueKey: `${schedule._id}:${intendedAt.toISOString()}`,
    scheduleVersion: schedule.version,
    status: "running",
    claimToken: schedule.claimToken,
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  schedule.runningOccurrenceId = occurrence._id;
  await schedule.save();
  const execution = await Execution.create({
    workflowId,
    ownerId: user._id,
    triggerType: "schedule",
    status: "Running",
    scheduleId: schedule._id,
    occurrenceId: occurrence._id,
    scheduledFor: intendedAt,
    scheduleTimezone: "UTC",
    scheduleVersion: schedule.version,
    actionsStarted: true,
    lockOwnerToken: schedule.claimToken,
    lockGeneration: 1,
    snapshot: { name: "Concurrent recovery", nodes: [], edges: [] },
  });
  await ScheduledOccurrence.updateOne(
    { _id: occurrence._id },
    { $set: { executionId: execution._id } },
  );
  await WorkflowExecutionLock.create({
    workflowId,
    ownerId: user._id,
    ownerToken: schedule.claimToken,
    generation: 1,
    expiresAt: new Date(Date.now() - 60_000),
  });

  await Promise.all([
    recoverExpiredSchedulerState(),
    recoverExpiredSchedulerState(),
  ]);

  assert.equal((await Execution.findById(execution._id)).status, "Uncertain");
  assert.equal(
    (await ScheduledOccurrence.findById(occurrence._id)).status,
    "uncertain",
  );
  assert.equal((await Schedule.findById(schedule._id)).runningOccurrenceId, null);
  const lock = await WorkflowExecutionLock.findOne({ workflowId });
  assert.equal(lock.generation, 2);
  assert.notEqual(lock.ownerToken, schedule.claimToken);
  await releaseWorkflowLock(lock, lock.ownerToken);
});

test("orphan recovery cannot clear a newer occurrence pointer", async () => {
  const owner = await authenticatedAgent("scheduler-stale-orphan@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Stale orphan owner" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);
  const user = await User.findOne({
    email: "scheduler-stale-orphan@example.com",
  });
  const intendedAt = new Date(Date.now() - 60_000);
  const schedule = await Schedule.create({
    workflowId,
    ownerId: user._id,
    status: "active",
    active: true,
    type: "interval",
    timezone: "UTC",
    intervalMinutes: 15,
    startAt: intendedAt,
    nextRunAt: intendedAt,
    claimToken: "new-owner-token",
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });
  const staleOccurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt: new Date(intendedAt.getTime() - 15 * 60_000),
    uniqueKey: `${schedule._id}:stale`,
    scheduleVersion: schedule.version,
    status: "running",
    claimToken: "old-owner-token",
    leaseExpiresAt: new Date(Date.now() - 60_000),
  });
  const currentOccurrence = await ScheduledOccurrence.create({
    scheduleId: schedule._id,
    ownerId: user._id,
    workflowId,
    intendedAt,
    uniqueKey: `${schedule._id}:${intendedAt.toISOString()}`,
    scheduleVersion: schedule.version,
    status: "running",
    claimToken: "new-owner-token",
    leaseExpiresAt: new Date(Date.now() + 60_000),
  });
  schedule.runningOccurrenceId = currentOccurrence._id;
  await schedule.save();

  await recoverExpiredSchedulerState();

  const recoveredSchedule = await Schedule.findById(schedule._id);
  assert.equal(
    (await ScheduledOccurrence.findById(staleOccurrence._id)).status,
    "failed",
  );
  assert.equal(
    recoveredSchedule.runningOccurrenceId.toString(),
    currentOccurrence._id.toString(),
  );
  assert.equal(recoveredSchedule.claimToken, "new-owner-token");
});

test("execution history is paginated, owner-scoped, and exposes safe details", async () => {
  const owner = await authenticatedAgent("execution-history-owner@example.com");
  const other = await authenticatedAgent("execution-history-other@example.com");
  const ownerUser = await User.findOne({ email: "execution-history-owner@example.com" });
  const otherUser = await User.findOne({ email: "execution-history-other@example.com" });
  const workflow = await Workflow.create({
    ownerId: ownerUser._id,
    name: "History workflow",
    nodes: [],
    edges: [],
  });
  const otherWorkflow = await Workflow.create({
    ownerId: otherUser._id,
    name: "Other history workflow",
    nodes: [],
    edges: [],
  });

  const uncertain = await Execution.create({
    workflowId: workflow._id,
    ownerId: ownerUser._id,
    triggerType: "schedule",
    status: "Uncertain",
    scheduledFor: new Date("2026-12-08T04:30:00.000Z"),
    scheduleTimezone: "Asia/Kolkata",
    snapshot: { name: "History workflow", nodes: [], edges: [] },
    error: {
      code: "EXECUTION_LEASE_LOST",
      message: "Scheduled execution lease expired",
    },
  });
  await Execution.create({
    workflowId: workflow._id,
    ownerId: ownerUser._id,
    triggerType: "manual",
    status: "Success",
    snapshot: { name: "History workflow", nodes: [], edges: [] },
  });
  await Execution.create({
    workflowId: otherWorkflow._id,
    ownerId: otherUser._id,
    triggerType: "manual",
    status: "Success",
    snapshot: { name: "Other history workflow", nodes: [], edges: [] },
  });

  const list = await owner
    .get(`/api/workflows/${workflow.id}/executions?page=1&limit=1`)
    .set("Origin", clientOrigin);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.executions.length, 1);
  assert.equal(list.body.data.pagination.total, 2);
  assert.equal(list.body.data.pagination.totalPages, 2);
  assert.equal(list.body.data.pagination.hasNextPage, true);

  const detail = await owner
    .get(`/api/executions/${uncertain.id}`)
    .set("Origin", clientOrigin);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.status, "Uncertain");
  assert.equal(detail.body.data.triggerType, "schedule");
  assert.equal(detail.body.data.scheduleTimezone, "Asia/Kolkata");
  assert.equal(detail.body.data.error.code, "EXECUTION_LEASE_LOST");

  const logs = await owner
    .get(`/api/executions/${uncertain.id}/logs`)
    .set("Origin", clientOrigin);
  assert.equal(logs.status, 200);
  assert.deepEqual(logs.body.data.nodeLogs, []);

  const foreignWorkflow = await other
    .get(`/api/workflows/${workflow.id}/executions`)
    .set("Origin", clientOrigin);
  assert.equal(foreignWorkflow.status, 404);

  const foreignDetail = await other
    .get(`/api/executions/${uncertain.id}`)
    .set("Origin", clientOrigin);
  assert.equal(foreignDetail.status, 404);

  const invalidPagination = await owner
    .get(`/api/workflows/${workflow.id}/executions?page=0&limit=101`)
    .set("Origin", clientOrigin);
  assert.equal(invalidPagination.status, 400);
});

test("rejects invalid schedules and interval values below 15 minutes", async () => {
  const owner = await authenticatedAgent("schedule-validation@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Validation workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);

  const invalidInterval = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "interval",
      timezone: "UTC",
      intervalMinutes: 14,
    });
  assert.equal(invalidInterval.status, 400);

  const invalidTimezone = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "daily",
      timezone: "Invalid/Timezone",
      time: "09:00",
    });
  assert.equal(invalidTimezone.status, 400);

  const invalidMonthly = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "monthly",
      timezone: "UTC",
      dayOfMonth: 32,
      time: "09:00",
    });
  assert.equal(invalidMonthly.status, 400);

  const pastOneTime = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "oneTime",
      timezone: "UTC",
      oneTimeAt: new Date(Date.now() - 60 * 1000).toISOString(),
    });
  assert.equal(pastOneTime.status, 400);
});

test("calculates UTC recurrence, DST gaps, monthly skips, and IANA zones", () => {
  assert.equal(validateIanaTimezone("America/New_York"), true);
  assert.equal(validateIanaTimezone("Invalid/Timezone"), false);

  const dstGap = calculateNextRun(
    {
      type: "daily",
      timezone: "America/New_York",
      time: "02:30",
    },
    new Date("2026-03-08T07:00:00.000Z"),
  );
  assert.equal(dstGap.toISOString(), "2026-03-09T06:30:00.000Z");

  const ambiguous = calculateNextRun(
    {
      type: "daily",
      timezone: "America/New_York",
      time: "01:30",
    },
    new Date("2026-10-31T12:00:00.000Z"),
  );
  assert.equal(ambiguous.toISOString(), "2026-11-01T05:30:00.000Z");

  const monthly = calculateNextRun(
    {
      type: "monthly",
      timezone: "UTC",
      dayOfMonth: 31,
      time: "09:00",
    },
    new Date("2026-01-31T09:00:00.000Z"),
  );
  assert.equal(monthly.toISOString(), "2026-03-31T09:00:00.000Z");
});

test("rejects malformed schedule date updates and validates direct model recurrence", async () => {
  const owner = await authenticatedAgent("schedule-malformed@example.com");
  const workflow = await owner
    .post("/api/workflows")
    .set("Origin", clientOrigin)
    .send({ name: "Malformed schedule workflow" });
  const workflowId = workflow.body.data._id;
  await saveScheduleWorkflowGraph(owner, workflowId);

  const created = await owner
    .post(`/api/workflows/${workflowId}/schedules`)
    .set("Origin", clientOrigin)
    .send({
      type: "daily",
      timezone: "UTC",
      time: "09:00",
    });
  assert.equal(created.status, 201);

  const malformedDate = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${created.body.data._id}`)
    .set("Origin", clientOrigin)
    .send({ oneTimeAt: "not-a-date" });
  assert.equal(malformedDate.status, 400);
  assert.equal(malformedDate.body.error.code, "INVALID_SCHEDULE");

  await assert.rejects(
    Schedule.create({
      workflowId,
      ownerId: await User.findOne({ email: "schedule-malformed@example.com" }).then(
        (user) => user._id,
      ),
      type: "daily",
      timezone: "UTC",
    }),
    /time/i,
  );

  await assert.rejects(
    Schedule.create({
      workflowId,
      ownerId: await User.findOne({ email: "schedule-malformed@example.com" }).then(
        (user) => user._id,
      ),
      type: "interval",
      timezone: "UTC",
      intervalMinutes: 14,
    }),
    /15 minutes/i,
  );

  const directDaily = await Schedule.findOne({
    workflowId,
    ownerId: await User.findOne({
      email: "schedule-malformed@example.com",
    }).then((user) => user._id),
  });
  assert.ok(directDaily);

  await assert.rejects(
    Schedule.updateOne(
      { _id: directDaily._id },
      { $set: { intervalMinutes: 14 } },
    ),
    /interval must be an integer of at least 15 minutes/i,
  );

  await assert.rejects(
    Schedule.updateOne(
      { _id: directDaily._id },
      { $unset: { time: 1 } },
    ),
    /time/i,
  );

  await assert.rejects(
    Schedule.updateMany(
      { workflowId },
      { $set: { intervalMinutes: 14 } },
    ),
    /interval must be an integer of at least 15 minutes/i,
  );

  const generalActiveUpdate = await owner
    .patch(`/api/workflows/${workflowId}/schedules/${created.body.data._id}`)
    .set("Origin", clientOrigin)
    .send({ active: false });
  assert.equal(generalActiveUpdate.status, 400);
});
