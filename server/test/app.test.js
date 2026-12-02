import "dotenv/config";

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import mongoose from "mongoose";
import request from "supertest";

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Workflow from "../src/models/workflow.model.js";

const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const testMongoUri =
  process.env.MONGODB_TEST_URI ||
  "mongodb://127.0.0.1:27017/workflow_automation_test";

process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
const testPassword = randomBytes(24).toString("hex");

before(async () => {
  try {
    await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 3000 });
    await Promise.all([User.init(), Workflow.init()]);
  } catch {
    throw new Error(
      "MongoDB integration tests require a reachable test database. Set MONGODB_TEST_URI to a dedicated test database.",
    );
  }
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Workflow.deleteMany({})]);
});

after(async () => {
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

test("registers a user without returning or selecting the password hash", async () => {
  const response = await register("  User@Example.com  ", "Test User");

  assert.equal(response.status, 201);
  assert.equal(response.body.data.email, "user@example.com");
  assert.equal(Object.hasOwn(response.body.data, "passwordHash"), false);

  const storedUser = await User.findOne({ email: "user@example.com" }).select(
    "+passwordHash",
  );
  assert.ok(storedUser.passwordHash);
  assert.equal(Object.hasOwn(storedUser.toJSON(), "passwordHash"), false);
});

test("rejects duplicate email registration with HTTP 409", async () => {
  await register("duplicate@example.com");
  const response = await register("DUPLICATE@example.com");

  assert.equal(response.status, 409);
});

test("logs in with valid credentials and sets an HTTP-only auth cookie", async () => {
  await register("login@example.com");
  const response = await login("login@example.com");

  assert.equal(response.status, 200);
  assert.equal(response.body.data.email, "login@example.com");
  assert.match(response.headers["set-cookie"][0], /HttpOnly/i);
  assert.equal(Object.hasOwn(response.body.data, "passwordHash"), false);
});

test("rejects an incorrect password with HTTP 401", async () => {
  await register("wrong-password@example.com");
  const response = await login(
    "wrong-password@example.com",
    `invalid-${randomBytes(12).toString("hex")}`,
  );

  assert.equal(response.status, 401);
});

test("rejects unauthenticated access to protected routes", async () => {
  const response = await request(app)
    .get("/api/auth/me")
    .set("Origin", clientOrigin);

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

  const deleteResponse = await owner
    .delete(`/api/workflows/${workflowId}`)
    .set("Origin", clientOrigin);
  assert.equal(deleteResponse.status, 204);

  const ownerCannotReadDeleted = await owner.get(
    `/api/workflows/${workflowId}`,
  );
  assert.equal(ownerCannotReadDeleted.status, 404);
});
