import assert from "node:assert/strict";
import { test } from "node:test";

import mongoose from "mongoose";

import Execution from "../src/models/execution.model.js";
import { createExecutionContext, resolveFieldPath } from "../src/services/execution-context.service.js";
import {
  MAX_EXECUTION_DOCUMENT_BYTES,
  MAX_SNAPSHOT_BYTES,
  getExecutionDocumentSize,
  sanitizeExecutionValue,
} from "../src/services/execution-data.service.js";
import { executeWorkflow } from "../src/services/execution.service.js";
import { validateWorkflowGraph } from "../src/services/graph-validation.service.js";
import { validateSchedulerConfiguration } from "../src/config/scheduler.config.js";

function node(id, type, config = {}) {
  return { id, type, data: { config } };
}

function edge(id, source, target, sourceHandle) {
  return { id, source, target, ...(sourceHandle ? { sourceHandle } : {}) };
}

function validWorkflow({
  triggerType = "manual",
  nodes = [node("trigger", "trigger", { triggerType })],
  edges = [],
} = {}) {
  return { name: "Test workflow", nodes, edges };
}

function executionRecord(onSave) {
  return {
    nodeLogs: [],
    async save() {
      onSave?.(this);
    },
  };
}

async function runCondition(actual, value, operator = "equals", field = "trigger.payload.value") {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", { triggerType: "manual" }),
      node("condition", "condition", { field, operator, value }),
    ],
    edges: [edge("trigger-condition", "trigger", "condition")],
  });
  const { execution } = await executeWorkflow({
    workflow,
    execution: executionRecord(),
    triggerInput: { value: actual },
    actionHandlers: new Map(),
  });
  return execution;
}

test("Execution model validates status, trigger type, snapshot, and node logs", async () => {
  const valid = new Execution({
    workflowId: new mongoose.Types.ObjectId(),
    ownerId: new mongoose.Types.ObjectId(),
    triggerType: "manual",
    snapshot: { name: "Snapshot", nodes: [], edges: [] },
    nodeLogs: [
      {
        nodeId: "action",
        type: "action",
        status: "success",
        startedAt: new Date(),
        completedAt: new Date(),
        durationMs: 0,
      },
    ],
  });
  await valid.validate();

  const invalid = new Execution({
    workflowId: new mongoose.Types.ObjectId(),
    ownerId: new mongoose.Types.ObjectId(),
    triggerType: "schedule",
    status: "Queued",
    snapshot: { name: "Snapshot", nodes: [], edges: [] },
    nodeLogs: [{ nodeId: "action", type: "action", status: "pending" }],
  });
  await assert.rejects(invalid.validate(), mongoose.Error.ValidationError);
});

test("Execution model indexes owner and workflow history newest-first", () => {
  const indexes = Execution.schema.indexes();
  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.ownerId === 1 &&
        keys.startedAt === -1 &&
        options.name === "execution_history_by_owner",
    ),
  );
  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.workflowId === 1 &&
        keys.startedAt === -1 &&
        options.name === "execution_history_by_workflow",
    ),
  );
});

test("graph validation requires exactly one trigger", () => {
  assert.throws(
    () => validateWorkflowGraph(validWorkflow({ nodes: [] })),
    { code: "INVALID_WORKFLOW_GRAPH" },
  );
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          nodes: [
            node("first", "trigger", { triggerType: "manual" }),
            node("second", "trigger", { triggerType: "webhook" }),
          ],
        }),
      ),
    /exactly one Trigger/,
  );
});

test("graph validation requires safe unique node IDs", () => {
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          nodes: [
            node("__proto__", "trigger", { triggerType: "manual" }),
          ],
        }),
      ),
    /Node ID must be a valid/,
  );
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          nodes: [
            node("duplicate", "trigger", { triggerType: "manual" }),
            node("duplicate", "action"),
          ],
        }),
      ),
    /Duplicate node ID/,
  );
});

test("scheduler rejects unsafe lease and shutdown relationships", () => {
  assert.throws(
    () =>
      validateSchedulerConfiguration({
        leaseMs: 1000,
        renewalMs: 1000,
        pollMs: 100,
        batchSize: 20,
        executionTimeoutMs: 500,
        shutdownGraceMs: 500,
      }),
    /strictly shorter/,
  );
  assert.throws(
    () =>
      validateSchedulerConfiguration({
        leaseMs: 30000,
        renewalMs: 5000,
        pollMs: 100,
        batchSize: 20,
        executionTimeoutMs: 60000,
        shutdownGraceMs: 5000,
      }),
    /SCHEDULER_SHUTDOWN_GRACE_MS/,
  );
});

test("execution context accepts schedule trigger payload", () => {
  const context = createExecutionContext("schedule", { source: "scheduler" });
  assert.equal(context.trigger.type, "schedule");
  assert.deepEqual(context.trigger.payload, { source: "scheduler" });
});

test("graph validation accepts manual, webhook, and schedule triggers", () => {
  assert.equal(validateWorkflowGraph(validWorkflow()).triggerType, "manual");
  assert.equal(
    validateWorkflowGraph(
      validWorkflow({ triggerType: "webhook" }),
    ).triggerType,
    "webhook",
  );
  assert.equal(
    validateWorkflowGraph(
      validWorkflow({ triggerType: "schedule" }),
    ).triggerType,
    "schedule",
  );
  assert.throws(
    () => validateWorkflowGraph(validWorkflow({ triggerType: "unknown" })),
    /must be manual, webhook, or schedule/,
  );
});

test("graph validation rejects malformed edges and missing node references", () => {
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          edges: [{ id: "dangling", source: "trigger", target: "missing" }],
        }),
      ),
    /references a missing node/,
  );
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          nodes: [
            node("trigger", "trigger", { triggerType: "manual" }),
            node("action", "action"),
          ],
          edges: [{ id: "malformed", source: "trigger" }],
        }),
      ),
    /Edge target must be a valid/,
  );
});

test("graph validation rejects cycles, including disconnected cycles", () => {
  assert.throws(
    () =>
      validateWorkflowGraph(
        validWorkflow({
          nodes: [
              node("trigger", "trigger", { triggerType: "manual" }),
            node("first", "action"),
            node("second", "action"),
          ],
          edges: [
            edge("first-to-second", "first", "second"),
            edge("second-to-first", "second", "first"),
          ],
        }),
      ),
    /cannot contain cycles/,
  );
});

test("graph validation checks condition handles and identifies unreachable nodes", () => {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", { triggerType: "manual" }),
      node("condition", "condition"),
      node("true-action", "action"),
      node("false-action", "action"),
      node("orphan", "action"),
    ],
    edges: [
      edge("trigger-to-condition", "trigger", "condition"),
      edge("condition-true", "condition", "true-action", "true"),
      edge("condition-false", "condition", "false-action", "false"),
    ],
  });
  const graph = validateWorkflowGraph(workflow);
  assert.deepEqual([...graph.reachableNodeIds], [
    "trigger",
    "condition",
    "false-action",
    "true-action",
  ]);
  assert.deepEqual(graph.unreachableNodes.map(({ id }) => id), ["orphan"]);
  assert.deepEqual(graph.warnings, [
    { code: "UNREACHABLE_NODE", nodeId: "orphan" },
  ]);

  assert.throws(
    () =>
      validateWorkflowGraph({
        ...workflow,
        edges: [
          ...workflow.edges.slice(0, 1),
          edge("invalid-branch", "condition", "true-action", "output"),
        ],
      }),
    /true or false source handle/,
  );
});

test("invalid graph validation persists a safe Failed execution", async () => {
  const savedStatuses = [];
  const execution = executionRecord((saved) => {
    savedStatuses.push(saved.status);
  });
  execution.status = "Running";
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", { triggerType: "manual" }),
      node("duplicate", "action"),
      node("duplicate", "action"),
    ],
  });

  const result = await executeWorkflow({
    workflow,
    execution,
    triggerInput: { password: "never-persist-this" },
    actionHandlers: new Map(),
  });

  assert.equal(result.execution.status, "Failed");
  assert.deepEqual(savedStatuses, ["Failed"]);
  assert.equal(result.execution.completedAt instanceof Date, true);
  assert.equal(result.execution.nodeLogs.length, 0);
  assert.equal(result.execution.error.code, "INVALID_WORKFLOW_GRAPH");
  assert.equal(result.execution.error.message, "Workflow graph validation failed");
  assert.equal(result.execution.error.nodeId, "duplicate");
  assert.equal(JSON.stringify(result.execution).includes("never-persist-this"), false);
  assert.equal(JSON.stringify(result.execution).includes("Duplicate node ID"), false);
});

test("execution context initializes the agreed shape and resolves nested paths safely", () => {
  const context = createExecutionContext("webhook", {
    customer: { email: "person@example.com" },
  });
  assert.deepEqual(context, {
    trigger: {
      type: "webhook",
      payload: { customer: { email: "person@example.com" } },
    },
    nodes: {},
  });
  assert.equal(
    resolveFieldPath(context, "trigger.payload.customer.email"),
    "person@example.com",
  );
  assert.equal(resolveFieldPath(context, "trigger.payload.missing.value"), undefined);
  assert.equal(resolveFieldPath(context, "trigger.payload.__proto__.polluted"), undefined);
  assert.equal(resolveFieldPath(context, "trigger..payload"), undefined);
  assert.equal(resolveFieldPath(context, "trigger.payload.constructor"), undefined);
});

test("execution data redacts every required sensitive key recursively", () => {
  assert.deepEqual(
    sanitizeExecutionValue({
      privateKey: "a",
      private_key: "b",
      access_key: "c",
      accessKey: "d",
      clientSecret: "e",
      client_secret: "f",
      apiKey: "g",
      api_key: "h",
      password: "i",
      token: "j",
      authorization: "k",
      credentials: "l",
      headers: {
        Authorization: "m",
        "X-Session": "n",
        "X-ApiSecret": "o",
        Accept: "application/json",
      },
      metadata: [
        "plain",
        {
          nested: [
            { password: "m" },
            { "X-SignatureKey": "p" },
          ],
        },
      ],
    }),
    {
      privateKey: "[REDACTED]",
      private_key: "[REDACTED]",
      access_key: "[REDACTED]",
      accessKey: "[REDACTED]",
      clientSecret: "[REDACTED]",
      client_secret: "[REDACTED]",
      apiKey: "[REDACTED]",
      api_key: "[REDACTED]",
      password: "[REDACTED]",
      token: "[REDACTED]",
      authorization: "[REDACTED]",
      credentials: "[REDACTED]",
      headers: {
        Authorization: "[REDACTED]",
        "X-Session": "[REDACTED]",
        "X-ApiSecret": "[REDACTED]",
        Accept: "[REDACTED]",
      },
      metadata: [
        "plain",
        {
          nested: [
            { password: "[REDACTED]" },
            { "X-SignatureKey": "[REDACTED]" },
          ],
        },
      ],
    },
  );
});

test("execution data omits oversized individual payloads", () => {
  assert.equal(
    sanitizeExecutionValue({ payload: "large" }, 5),
    "[Omitted: exceeds 5-byte storage limit]",
  );
});

test("execution traverses condition branches and invokes supplied action handlers", async () => {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", {
        triggerType: "manual",
        apiToken: "private-config",
      }),
      node("condition", "condition", {
        field: "trigger.payload.customer.email",
        operator: "equals",
        value: "person@example.com",
      }),
      node("yes", "action", { actionType: "test" }),
      node("no", "action", { actionType: "test" }),
    ],
    edges: [
      edge("trigger-condition", "trigger", "condition"),
      edge("condition-yes", "condition", "yes", "true"),
      edge("condition-no", "condition", "no", "false"),
    ],
  });
  const execution = executionRecord();
  const result = await executeWorkflow({
    workflow,
    execution,
    triggerInput: {
      customer: { email: "person@example.com" },
      accessToken: "private-input",
      credentials: "private-credentials",
      metadata: [{ privateKey: "private-nested-input" }],
    },
    actionHandlers: new Map([
      ["test", async ({ node: actionNode }) => ({ executed: actionNode.id })],
    ]),
  });

  assert.equal(result.execution.status, "Success");
  assert.deepEqual(result.execution.nodeLogs.map(({ nodeId, status }) => [nodeId, status]), [
    ["trigger", "success"],
    ["condition", "success"],
    ["yes", "success"],
    ["no", "skipped"],
  ]);
  assert.deepEqual(result.execution.result.yes, { executed: "yes" });
  assert.equal(result.execution.snapshot.name, workflow.name);
  assert.equal(result.execution.snapshot.nodes[0].id, workflow.nodes[0].id);
  assert.equal(result.execution.input.accessToken, "[REDACTED]");
  assert.equal(
    result.execution.input.metadata[0].privateKey,
    "[REDACTED]",
  );
  assert.equal(
    result.execution.nodeLogs[0].output.metadata[0].privateKey,
    "[REDACTED]",
  );
  assert.equal(result.execution.snapshot.nodes[0].data.config.apiToken, "[REDACTED]");
  const actionLog = result.execution.nodeLogs.find(({ nodeId }) => nodeId === "yes");
  assert.deepEqual(actionLog.input, {
    previousNodeId: "condition",
    previousOutput: true,
  });
});

test("typed condition comparisons preserve numbers, strings, booleans, and operators", async () => {
  assert.equal((await runCondition(5, "5")).result.condition, true);
  assert.equal((await runCondition("5", "5")).result.condition, true);
  assert.equal((await runCondition(true, "true")).result.condition, true);
  assert.equal((await runCondition(false, "false")).result.condition, true);
  assert.equal((await runCondition(5, "4", "greaterThan")).result.condition, true);
  assert.equal((await runCondition(5, "6", "lessThan")).result.condition, true);
  assert.equal(
    (await runCondition("workflow", "flow", "contains")).result.condition,
    true,
  );
  assert.equal(
    (await runCondition("workflow", "flow", "notEquals")).result.condition,
    true,
  );
  assert.equal((await runCondition(0, "", "exists")).result.condition, true);
  assert.equal(
    (await runCondition({ value: 1 }, "anything", "exists", "trigger.payload.missing"))
      .result.condition,
    false,
  );
});

test("invalid numeric condition values fail safely instead of comparing as false", async () => {
  const equality = await runCondition(5, "five");
  assert.equal(equality.status, "Failed");
  assert.equal(equality.error.code, "INVALID_NUMERIC_COMPARISON");
  assert.equal(equality.error.message, "Node execution failed");

  const comparison = await runCondition(5, "5abc", "greaterThan");
  assert.equal(comparison.status, "Failed");
  assert.equal(comparison.error.code, "INVALID_NUMERIC_COMPARISON");
});

test("aggregate execution storage limits save a Failed record and stay under budget", async () => {
  const actionCount = 160;
  const nodes = [node("trigger", "trigger", { triggerType: "manual" })];
  const edges = [];
  for (let index = 0; index < actionCount; index += 1) {
    const id = `action-${index}`;
    nodes.push(node(id, "action", { actionType: "large-output" }));
    edges.push(
      edge(
        `edge-${index}`,
        index === 0 ? "trigger" : `action-${index - 1}`,
        id,
      ),
    );
  }
  const workflow = validWorkflow({ nodes, edges });
  const savedStatuses = [];
  const execution = executionRecord((saved) => {
    savedStatuses.push(saved.status);
  });

  const result = await executeWorkflow({
    workflow,
    execution,
    actionHandlers: new Map([
      ["large-output", async () => ({ value: "x".repeat(48 * 1024) })],
    ]),
  });

  assert.equal(result.execution.status, "Failed");
  assert.equal(
    result.execution.error.code,
    "EXECUTION_STORAGE_LIMIT_EXCEEDED",
  );
  assert.deepEqual(savedStatuses, ["Running", "Failed"]);
  assert.ok(getExecutionDocumentSize(result.execution) < MAX_EXECUTION_DOCUMENT_BYTES);
  assert.ok(result.execution.nodeLogs.some(({ status }) => status === "skipped"));
});

test("oversized snapshots are saved as Failed executions rather than left Running", async () => {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", {
        triggerType: "manual",
        notes: "x".repeat(MAX_SNAPSHOT_BYTES),
      }),
    ],
  });
  const savedStatuses = [];
  const execution = executionRecord((saved) => {
    savedStatuses.push(saved.status);
  });
  execution.status = "Running";

  const result = await executeWorkflow({
    workflow,
    execution,
    actionHandlers: new Map(),
  });

  assert.equal(result.execution.status, "Failed");
  assert.equal(result.execution.error.code, "EXECUTION_SNAPSHOT_TOO_LARGE");
  assert.deepEqual(savedStatuses, ["Failed"]);
  assert.deepEqual(result.execution.snapshot.nodes, []);
});

test("execution that completes within its deadline is saved as Success", async () => {
  const savedStatuses = [];
  const result = await executeWorkflow({
    workflow: validWorkflow({
      nodes: [
        node("trigger", "trigger", { triggerType: "manual" }),
        node("action", "action", { actionType: "test" }),
      ],
      edges: [edge("trigger-action", "trigger", "action")],
    }),
    execution: executionRecord((saved) => savedStatuses.push(saved.status)),
    executionTimeoutMs: 1_000,
    actionHandlers: new Map([["test", async () => ({ ok: true })]]),
  });

  assert.equal(result.execution.status, "Success");
  assert.deepEqual(savedStatuses, ["Running", "Success"]);
});

test("execution timeout is persisted and late handler completion cannot overwrite it", async () => {
  const savedStatuses = [];
  const execution = executionRecord((saved) => savedStatuses.push(saved.status));
  const result = await executeWorkflow({
    workflow: validWorkflow({
      nodes: [
        node("trigger", "trigger", { triggerType: "manual" }),
        node("slow", "action", { actionType: "slow" }),
      ],
      edges: [edge("trigger-slow", "trigger", "slow")],
    }),
    execution,
    executionTimeoutMs: 20,
    actionHandlers: new Map([
      [
        "slow",
        () => new Promise((resolve) => setTimeout(() => resolve("late"), 80)),
      ],
    ]),
  });

  assert.equal(result.execution.status, "Failed");
  assert.deepEqual(result.execution.error, {
    code: "EXECUTION_TIMEOUT",
    message: "Workflow execution exceeded the maximum duration",
  });
  assert.deepEqual(savedStatuses, ["Running", "Failed"]);

  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(execution.status, "Failed");
  assert.deepEqual(savedStatuses, ["Running", "Failed"]);
});

test("execution stops at a failed handler and marks remaining reachable nodes skipped", async () => {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", { triggerType: "manual" }),
      node("first", "action", { actionType: "test" }),
      node("second", "action", { actionType: "test" }),
    ],
    edges: [
      edge("trigger-first", "trigger", "first"),
      edge("first-second", "first", "second"),
    ],
  });
  const execution = executionRecord();
  const result = await executeWorkflow({
    workflow,
    execution,
    actionHandlers: new Map([
      ["test", async () => {
        const error = new Error("sensitive provider detail");
        error.code = "PROVIDER_FAILURE";
        throw error;
      }],
    ]),
  });

  assert.equal(result.execution.status, "Failed");
  assert.equal(result.execution.error.nodeId, "first");
  assert.equal(result.execution.error.message, "Node execution failed");
  assert.deepEqual(result.execution.nodeLogs.map(({ nodeId, status }) => [nodeId, status]), [
    ["trigger", "success"],
    ["first", "failed"],
    ["second", "skipped"],
  ]);
});

test("execution keeps prior action outputs when a later action fails", async () => {
  const workflow = validWorkflow({
    nodes: [
      node("trigger", "trigger", { triggerType: "manual" }),
      node("first", "action", { actionType: "success" }),
      node("failure", "action", { actionType: "failure" }),
      node("last", "action", { actionType: "success" }),
    ],
    edges: [
      edge("trigger-first", "trigger", "first"),
      edge("first-failure", "first", "failure"),
      edge("failure-last", "failure", "last"),
    ],
  });
  let lastActionCalled = false;
  const result = await executeWorkflow({
    workflow,
    execution: executionRecord(),
    actionHandlers: new Map([
      ["success", async ({ node: actionNode }) => {
        if (actionNode.id === "last") {
          lastActionCalled = true;
        }
        return { id: actionNode.id };
      }],
      ["failure", async () => {
        const error = new Error("sensitive provider message");
        error.code = "PROVIDER_FAILURE";
        throw error;
      }],
    ]),
  });

  assert.equal(result.execution.status, "Failed");
  assert.deepEqual(result.execution.result.first, { id: "first" });
  assert.equal(result.execution.result.last, undefined);
  assert.equal(lastActionCalled, false);
  assert.deepEqual(
    result.execution.nodeLogs.map(({ nodeId, status }) => [nodeId, status]),
    [
      ["trigger", "success"],
      ["first", "success"],
      ["failure", "failed"],
      ["last", "skipped"],
    ],
  );
});

test("unexpected terminal save errors retry a safe Failed execution", async () => {
  const attemptedStatuses = [];
  const persistedStatuses = [];
  const execution = executionRecord((saved) => {
    attemptedStatuses.push(saved.status);
    if (attemptedStatuses.length === 2) {
      throw new Error("private database detail");
    }
    persistedStatuses.push(saved.status);
  });

  const result = await executeWorkflow({
    workflow: validWorkflow(),
    execution,
    actionHandlers: new Map(),
  });

  assert.equal(result.execution.status, "Failed");
  assert.deepEqual(attemptedStatuses, ["Running", "Success", "Failed"]);
  assert.deepEqual(persistedStatuses, ["Running", "Failed"]);
  assert.equal(result.execution.error.code, "NODE_EXECUTION_FAILED");
  assert.equal(result.execution.error.message, "Node execution failed");
  assert.equal(JSON.stringify(result.execution).includes("private database detail"), false);
});
