import "dotenv/config";

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import mongoose from "mongoose";
import request from "supertest";

process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
process.env.WORKFLOW_EXECUTION_TIMEOUT_MS = "1000";

const { default: app } = await import("../src/app.js");
const Execution = (await import("../src/models/execution.model.js")).default;
const User = (await import("../src/models/user.model.js")).default;
const Workflow = (await import("../src/models/workflow.model.js")).default;
const EmailVerification = (
  await import("../src/models/email-verification.model.js")
).default;

const testMongoUri =
  process.env.MONGODB_TEST_URI ||
  "mongodb://127.0.0.1:27017/workflow_automation_test";

function databaseName(uri) {
  try {
    return new URL(uri).pathname.replace(/^\/+/, "");
  } catch {
    return "";
  }
}

before(async () => {
  assert.ok(databaseName(testMongoUri));
  assert.notEqual(
    databaseName(testMongoUri),
    databaseName(process.env.MONGODB_URI),
    "Webhook integration tests must use a dedicated test database",
  );
  try {
    await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 3000 });
    await Promise.all([User.init(), Workflow.init(), Execution.init()]);
    await EmailVerification.createIndexes();
  } catch {
    throw new Error(
      "MongoDB integration tests require a reachable dedicated test database. Set MONGODB_TEST_URI.",
    );
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Workflow.deleteMany({}),
    Execution.deleteMany({}),
    EmailVerification.deleteMany({}),
  ]);
});

after(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

async function createWebhookWorkflow({
  active = true,
  triggerType = "webhook",
  nodes,
  edges = [],
} = {}) {
  const owner = await User.create({
    name: "Webhook test owner",
    email: `${randomBytes(8).toString("hex")}@example.com`,
    passwordHash: randomBytes(32).toString("hex"),
  });
  const credential = randomBytes(32).toString("base64url");
  const workflow = await Workflow.create({
    ownerId: owner._id,
    name: "Webhook test workflow",
    active,
    webhookTokenHash: createHash("sha256").update(credential).digest("hex"),
    nodes:
      nodes ?? [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType } },
        },
      ],
    edges,
  });
  return { workflow, credential, owner };
}

function postWebhook(workflowId, credential) {
  const call = request(app).post(`/api/webhooks/${workflowId}`);
  return credential ? call.set("Authorization", `Bearer ${credential}`) : call;
}

test("valid webhook runs persist each payload as an independent execution", async () => {
  const { workflow, credential, owner } = await createWebhookWorkflow();
  const firstPayload = { customer: { name: "Riley" }, orderId: 42 };
  const first = await postWebhook(workflow.id, credential)
    .set("Content-Type", "application/json")
    .send(firstPayload);

  assert.equal(first.status, 200);
  assert.equal(first.body.data.triggerType, "webhook");
  assert.equal(first.body.data.status, "Success");
  assert.deepEqual(first.body.data.result.trigger, firstPayload);
  const firstRecord = await Execution.findById(first.body.data.executionId);
  assert.ok(firstRecord);
  assert.equal(firstRecord.workflowId.toString(), workflow.id);
  assert.equal(firstRecord.ownerId.toString(), owner.id);
  assert.equal(firstRecord.status, "Success");
  assert.deepEqual(firstRecord.input, firstPayload);

  const secondPayload = { customer: { name: "Morgan" } };
  const second = await postWebhook(workflow.id, credential)
    .set("Content-Type", "application/json")
    .send(secondPayload);
  assert.equal(second.status, 200);
  assert.equal(second.body.data.status, "Success");
  assert.notEqual(second.body.data.executionId, first.body.data.executionId);
  assert.deepEqual(
    (await Execution.findById(second.body.data.executionId)).input,
    secondPayload,
  );
  assert.equal(await Execution.countDocuments({ workflowId: workflow._id }), 2);

  const responseJson = JSON.stringify([first.body, second.body]);
  assert.equal(responseJson.includes(credential), false);
  assert.equal(
    responseJson.includes(
      createHash("sha256").update(credential).digest("hex"),
    ),
    false,
  );
});

test("missing, malformed, invalid, cross-workflow, unknown, and inactive credentials are indistinguishable", async () => {
  const first = await createWebhookWorkflow();
  const second = await createWebhookWorkflow();
  const inactive = await createWebhookWorkflow({ active: false });
  const attempts = [
    postWebhook(first.workflow.id, "invalid"),
    postWebhook(first.workflow.id),
    request(app)
      .post(`/api/webhooks/${first.workflow.id}`)
      .set("Authorization", `Bearer ${first.credential} extra`),
    postWebhook(first.workflow.id, second.credential),
    postWebhook(inactive.workflow.id, inactive.credential),
    postWebhook(new mongoose.Types.ObjectId().toString(), first.credential),
    request(app)
      .post(`/api/webhooks/${first.workflow.id}`)
      .query({ credential: first.credential }),
    postWebhook("invalid-id", first.credential),
  ];

  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => loggedErrors.push(args.join(" "));
  try {
    for (const attempt of attempts) {
      const response = await attempt
        .set("Content-Type", "application/json")
        .send({});
      assert.equal(response.status, 404);
      assert.deepEqual(response.body.error, {
        code: "WEBHOOK_NOT_FOUND",
        message: "Workflow not found",
      });
    }
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(loggedErrors.some((line) => line.includes(first.credential)), false);
  assert.equal(
    await Execution.countDocuments({
      workflowId: { $in: [first.workflow._id, second.workflow._id, inactive.workflow._id] },
    }),
    0,
  );
});

test("invalid and non-webhook trigger configurations are rejected before execution", async () => {
  const invalidTrigger = await createWebhookWorkflow({
    triggerType: "manual",
  });
  const missingTrigger = await createWebhookWorkflow({ nodes: [] });

  for (const fixture of [invalidTrigger, missingTrigger]) {
    const response = await postWebhook(fixture.workflow.id, fixture.credential)
      .set("Content-Type", "application/json")
      .send({});
    assert.equal(response.status, 400);
    assert.deepEqual(response.body.error, {
      code: "INVALID_WEBHOOK_CONFIGURATION",
      message: "Workflow does not have a valid webhook trigger configuration",
    });
  }
  assert.equal(await Execution.countDocuments({}), 0);
});

test("workflow failures and the shared deadline are persisted as failed executions", async () => {
  const actionFailure = await createWebhookWorkflow({
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "webhook" } },
      },
      {
        id: "unknown-action",
        type: "action",
        data: { config: { actionType: "not-registered" } },
      },
    ],
    edges: [{ id: "start-action", source: "trigger", target: "unknown-action" }],
  });
  const failed = await postWebhook(
    actionFailure.workflow.id,
    actionFailure.credential,
  )
    .set("Content-Type", "application/json")
    .send({ value: 1 });
  assert.equal(failed.status, 200);
  assert.equal(failed.body.data.status, "Failed");
  const failedRecord = await Execution.findById(failed.body.data.executionId);
  assert.equal(failedRecord.status, "Failed");
  assert.equal(failedRecord.error.code, "ACTION_HANDLER_NOT_REGISTERED");

  const timeout = await createWebhookWorkflow({
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "webhook" } },
      },
      {
        id: "delay",
        type: "action",
        data: { config: { actionType: "delay", duration: 5000, unit: "milliseconds" } },
      },
    ],
    edges: [{ id: "start-delay", source: "trigger", target: "delay" }],
  });
  const timedOut = await postWebhook(timeout.workflow.id, timeout.credential)
    .set("Content-Type", "application/json")
    .send({});
  assert.equal(timedOut.status, 200);
  assert.equal(timedOut.body.data.status, "Failed");
  assert.equal(timedOut.body.data.error.code, "EXECUTION_TIMEOUT");
  const timeoutRecord = await Execution.findById(timedOut.body.data.executionId);
  assert.equal(timeoutRecord.status, "Failed");
  assert.equal(timeoutRecord.error.code, "EXECUTION_TIMEOUT");
});

test("webhook rejects malformed JSON, non-object JSON, unsupported content types, and oversized bodies", async () => {
  const { workflow, credential } = await createWebhookWorkflow();
  const path = `/api/webhooks/${workflow.id}`;
  const malformed = await request(app)
    .post(path)
    .set("Authorization", `Bearer ${credential}`)
    .set("Content-Type", "application/json")
    .send("{malformed");
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, "INVALID_JSON_BODY");

  const nonObject = await postWebhook(workflow.id, credential)
    .set("Content-Type", "application/json")
    .send("[]");
  assert.equal(nonObject.status, 400);
  assert.equal(nonObject.body.error.code, "INVALID_WEBHOOK_BODY");

  const unsupported = await request(app)
    .post(path)
    .set("Authorization", `Bearer ${credential}`)
    .set("Content-Type", "text/plain")
    .send("payload");
  assert.equal(unsupported.status, 415);
  assert.equal(unsupported.body.error.code, "UNSUPPORTED_MEDIA_TYPE");

  const oversized = await postWebhook(workflow.id, credential)
    .set("Content-Type", "application/json")
    .send({ payload: "x".repeat(1024 * 1024) });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.body.error.code, "REQUEST_BODY_TOO_LARGE");
  assert.equal(await Execution.countDocuments({ workflowId: workflow._id }), 0);
});

test("webhook requests are rate limited", async () => {
  const workflowId = new mongoose.Types.ObjectId().toString();
  let limitedResponse;

  for (let attempt = 0; attempt < 101; attempt += 1) {
    const response = await request(app)
      .post(`/api/webhooks/${workflowId}`)
      .send({});
    if (response.status === 429) {
      limitedResponse = response;
      break;
    }
    assert.equal(response.status, 404);
  }

  assert.ok(limitedResponse);
  assert.deepEqual(limitedResponse.body.error, {
    code: "RATE_LIMITED",
    message: "Too many webhook requests. Try again later.",
  });
});

