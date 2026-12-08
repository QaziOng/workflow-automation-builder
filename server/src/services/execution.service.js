import { performance } from "node:perf_hooks";

import { createExecutionContext, resolveFieldPath } from "./execution-context.service.js";
import {
  EXECUTION_TERMINAL_RESERVE_BYTES,
  MAX_EXECUTION_DOCUMENT_BYTES,
  MAX_EXECUTION_REACHABLE_NODES,
  MAX_SNAPSHOT_BYTES,
  getExecutionDocumentSize,
  sanitizeExecutionValue,
} from "./execution-data.service.js";
import workflowActionHandlers from "./action-handlers.js";
import { validateWorkflowGraph } from "./graph-validation.service.js";
import { MAX_EXECUTION_DURATION_MS } from "../config/execution.config.js";
import { httpError } from "../utils/http-error.js";

const supportedConditionOperators = new Set([
  "equals",
  "notEquals",
  "contains",
  "greaterThan",
  "lessThan",
  "exists",
]);
const numericStringPattern =
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const NODE_LOG_ENCODING_RESERVE_BYTES = 256;

function executionTimeoutError() {
  const error = new Error(
    "Workflow execution exceeded the maximum duration",
  );
  error.code = "EXECUTION_TIMEOUT";
  return error;
}

function isExecutionTimedOut(control) {
  return (
    control.signal.aborted ||
    performance.now() >= control.deadline ||
    (typeof control.isStale === "function" && control.isStale())
  );
}

function assertExecutionActive(control) {
  if (isExecutionTimedOut(control)) {
    control.abortController.abort();
    throw executionTimeoutError();
  }
}

async function runActionWithinDeadline(action, control) {
  assertExecutionActive(control);
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(executionTimeoutError());
    control.signal.addEventListener("abort", onAbort, { once: true });
    if (control.signal.aborted) {
      onAbort();
    }
  });

  try {
    const output = await Promise.race([
      Promise.resolve().then(action),
      aborted,
    ]);
    assertExecutionActive(control);
    return output;
  } finally {
    control.signal.removeEventListener("abort", onAbort);
  }
}

function getActionHandler(actionHandlers, actionType) {
  if (actionHandlers instanceof Map) {
    return actionHandlers.get(actionType);
  }
  return actionHandlers?.[actionType];
}

function invalidNumericComparison() {
  throw httpError(
    400,
    "INVALID_NUMERIC_COMPARISON",
    "Condition value is invalid for a numeric comparison",
  );
}

function parseNumericValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== "string") {
    invalidNumericComparison();
  }

  const normalized = value.trim();
  if (!numericStringPattern.test(normalized)) {
    invalidNumericComparison();
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    invalidNumericComparison();
  }
  return parsed;
}

function conditionEquals(actual, expected) {
  if (typeof actual === "number") {
    return actual === parseNumericValue(expected);
  }
  if (typeof actual === "boolean") {
    if (typeof expected === "boolean") {
      return actual === expected;
    }
    if (expected === "true" || expected === "false") {
      return actual === (expected === "true");
    }
    if (typeof expected === "string") {
      throw httpError(
        400,
        "INVALID_BOOLEAN_COMPARISON",
        "Condition value is invalid for a boolean comparison",
      );
    }
  }
  return Object.is(actual, expected);
}

function evaluateCondition(node, context) {
  const config = node.data?.config;
  if (
    typeof config?.field !== "string" ||
    !supportedConditionOperators.has(config.operator)
  ) {
    throw httpError(
      400,
      "INVALID_CONDITION_CONFIGURATION",
      "Condition configuration is invalid",
    );
  }

  const actual = resolveFieldPath(context, config.field);
  const expected = config.value;
  switch (config.operator) {
    case "equals":
      return conditionEquals(actual, expected);
    case "notEquals":
      return !conditionEquals(actual, expected);
    case "contains":
      return (
        (typeof actual === "string" &&
          typeof expected === "string" &&
          actual.includes(expected)) ||
        (Array.isArray(actual) && actual.includes(expected))
      );
    case "greaterThan":
    case "lessThan": {
      if (typeof actual !== "number") {
        return false;
      }
      const numericActual = parseNumericValue(actual);
      const numericExpected = parseNumericValue(expected);
      return config.operator === "greaterThan"
        ? numericActual > numericExpected
        : numericActual < numericExpected;
    }
    case "exists":
      return actual !== undefined;
    default:
      return false;
  }
}

function safeFailure(error) {
  const code =
    typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)
      ? error.code
      : "NODE_EXECUTION_FAILED";
  return {
    code,
    message:
      code === "ACTION_HANDLER_NOT_REGISTERED"
        ? "No handler is registered for this action type"
        : code === "EXECUTION_TIMEOUT"
          ? "Workflow execution exceeded the maximum duration"
          : "Node execution failed",
  };
}

function triggerTypeIsSchedule(triggerType) {
  return triggerType === "schedule";
}

function safeValidationFailure(error) {
  const code =
    typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)
      ? error.code
      : "INVALID_WORKFLOW_GRAPH";
  return {
    ...(typeof error?.nodeId === "string" ? { nodeId: error.nodeId } : {}),
    code,
    message: "Workflow graph validation failed",
  };
}

function getValidationTriggerType(workflow) {
  const trigger = workflow?.nodes?.find(
    (node) => node?.type === "trigger" && node?.data?.config?.triggerType,
  );
  const triggerType = trigger?.data?.config?.triggerType;
  return triggerType === "manual" || triggerType === "webhook" || triggerType === "schedule"
    ? triggerType
    : "manual";
}

function makeNodeLog(node, status, startedAt, completedAt, input, output, error) {
  return {
    nodeId: node.id,
    type: node.type,
    status,
    input: sanitizeExecutionValue(input),
    output: output === undefined ? undefined : sanitizeExecutionValue(output),
    error,
    startedAt,
    completedAt,
    durationMs: Math.max(0, completedAt.getTime() - startedAt.getTime()),
  };
}

function getNodeLogInput(node, context, previousNodeId) {
  if (node.type === "trigger") {
    return { payload: context.trigger.payload };
  }
  if (node.type === "condition") {
    return {
      field: node.data?.config?.field,
      operator: node.data?.config?.operator,
    };
  }
  return {
    previousNodeId,
    previousOutput:
      previousNodeId === null
        ? context.trigger.payload
        : context.nodes[previousNodeId],
  };
}

function appendNodeLog(execution, log, storedBytes, maxBytes) {
  const logBytes =
    Buffer.byteLength(JSON.stringify(log), "utf8") +
    NODE_LOG_ENCODING_RESERVE_BYTES;
  if (storedBytes + logBytes > maxBytes) {
    return null;
  }

  execution.nodeLogs.push(log);
  return storedBytes + logBytes;
}

function storageLimitError(nodeId = undefined) {
  return {
    ...(nodeId ? { nodeId } : {}),
    code: "EXECUTION_STORAGE_LIMIT_EXCEEDED",
    message: "Execution storage limit exceeded",
  };
}

export function getWorkflowSnapshot(workflow) {
  return sanitizeExecutionValue(
    {
      name:
        typeof workflow?.name === "string"
          ? workflow.name.slice(0, 120)
          : "Workflow",
      nodes: Array.isArray(workflow?.nodes) ? workflow.nodes : [],
      edges: Array.isArray(workflow?.edges) ? workflow.edges : [],
    },
    MAX_SNAPSHOT_BYTES,
  );
}

async function failBeforeExecution({
  execution,
  workflow,
  triggerType,
  triggerInput,
  startedAt,
  error,
  snapshot,
  warnings,
  persistExecutionGuard,
  persistExecutionUpdate,
}) {
  const completedAt = new Date();
  execution.status = "Failed";
  execution.triggerType = triggerType;
  execution.input = sanitizeExecutionValue(triggerInput);
  execution.result = null;
  execution.error = error;
  execution.nodeLogs = [];
  execution.snapshot =
    snapshot ||
    getWorkflowSnapshot({
      name: workflow?.name,
      nodes: [],
      edges: [],
    });
  execution.startedAt = startedAt;
  execution.completedAt = completedAt;
  execution.durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());
  await saveExecution(execution, persistExecutionGuard, persistExecutionUpdate);
  return { execution, warnings };
}

async function saveExecution(
  execution,
  persistExecutionGuard,
  persistExecutionUpdate,
) {
  if (typeof execution.save !== "function") {
    throw new TypeError("Execution must be a persisted Execution document");
  }
  if (typeof persistExecutionUpdate === "function") {
    return persistExecutionUpdate(execution);
  }
  if (
    typeof persistExecutionGuard === "function" &&
    !(await persistExecutionGuard(execution))
  ) {
    return false;
  }
  await execution.save();
  return true;
}

async function executeWorkflowInternal({
  workflow,
  execution,
  triggerInput = {},
  triggerType,
  actionHandlers = workflowActionHandlers,
  persistExecutionGuard,
  persistExecutionUpdate,
  onActionStart,
}, state) {
  const { executionControl } = state;
  assertExecutionActive(executionControl);
  const startedAt = new Date();
  const snapshot = getWorkflowSnapshot(workflow);
  assertExecutionActive(executionControl);
  let graph;
  try {
    graph = validateWorkflowGraph(workflow);
  } catch (error) {
    const validationError = isExecutionTimedOut(executionControl)
      ? safeFailure(executionTimeoutError())
      : safeValidationFailure(error);
    return failBeforeExecution({
      execution,
      workflow,
      triggerType:
        triggerType === "manual" || triggerType === "webhook" || triggerType === "schedule"
          ? triggerType
          : getValidationTriggerType(workflow),
      triggerInput,
      startedAt,
      error: validationError,
      snapshot: typeof snapshot === "string" ? undefined : snapshot,
      warnings: [],
      persistExecutionGuard,
      persistExecutionUpdate,
    });
  }
  assertExecutionActive(executionControl);
  state.warnings = graph.warnings;
  const executionTriggerType = triggerType ?? graph.triggerType;
  if (typeof snapshot === "string") {
    return failBeforeExecution({
      execution,
      workflow,
      triggerType: executionTriggerType,
      triggerInput,
      startedAt,
      error: {
        ...storageLimitError(),
        code: "EXECUTION_SNAPSHOT_TOO_LARGE",
        message: "Workflow snapshot exceeds the execution storage limit",
      },
      warnings: graph.warnings,
      persistExecutionGuard,
      persistExecutionUpdate,
    });
  }
  if (graph.reachableNodeIds.size > MAX_EXECUTION_REACHABLE_NODES) {
    return failBeforeExecution({
      execution,
      workflow,
      triggerType: executionTriggerType,
      triggerInput,
      startedAt,
      error: {
        code: "EXECUTION_NODE_LIMIT_EXCEEDED",
        message: "Workflow exceeds the execution node limit",
      },
      snapshot,
      warnings: graph.warnings,
      persistExecutionGuard,
      persistExecutionUpdate,
    });
  }

  const context = createExecutionContext(executionTriggerType, triggerInput);
  state.context = context;
  execution.status = "Running";
  execution.triggerType = executionTriggerType;
  execution.input = sanitizeExecutionValue(triggerInput);
  execution.result = null;
  execution.error = null;
  execution.nodeLogs = [];
  execution.snapshot = snapshot;
  execution.startedAt = startedAt;
  execution.completedAt = null;
  execution.durationMs = null;
  await saveExecution(
    execution,
    persistExecutionGuard,
    persistExecutionUpdate,
  );
  let storedBytes = getExecutionDocumentSize(execution);

  const executedNodeIds = new Set();
  let currentNodeId = graph.triggerNode.id;
  let previousNodeId = null;
  let failed = false;

  while (currentNodeId) {
    const node = graph.nodesById.get(currentNodeId);
    const nodeStartedAt = new Date();
    const nodeInput = getNodeLogInput(node, context, previousNodeId);
    let output;

    try {
      assertExecutionActive(executionControl);
      if (node.type === "trigger") {
        output = context.trigger.payload;
      } else if (node.type === "condition") {
        output = evaluateCondition(node, context);
      } else {
        const actionType = node.data?.config?.actionType;
        const handler = getActionHandler(actionHandlers, actionType);
        if (typeof handler !== "function") {
          throw httpError(
            501,
            "ACTION_HANDLER_NOT_REGISTERED",
            "No handler is registered for this action type",
          );
        }
        await onActionStart?.(node);
        state.actionStarted = true;
        output = await runActionWithinDeadline(
          () =>
            handler({
              node,
              context,
              signal: executionControl.signal,
            }),
          executionControl,
        );
      }

      assertExecutionActive(executionControl);
      context.nodes[node.id] = output;
      executedNodeIds.add(node.id);
      const nodeCompletedAt = new Date();
      const successLog = makeNodeLog(
        node,
        "success",
        nodeStartedAt,
        nodeCompletedAt,
        nodeInput,
        output,
        null,
      );
      const nextStoredBytes = appendNodeLog(
        execution,
        successLog,
        storedBytes,
        MAX_EXECUTION_DOCUMENT_BYTES - EXECUTION_TERMINAL_RESERVE_BYTES,
      );
      if (nextStoredBytes === null) {
        execution.error = storageLimitError(node.id);
        failed = true;
        const compactLog = makeNodeLog(
          node,
          "success",
          nodeStartedAt,
          nodeCompletedAt,
          "[Omitted: aggregate storage limit]",
          "[Omitted: aggregate storage limit]",
          null,
        );
        storedBytes =
          appendNodeLog(
            execution,
            compactLog,
            storedBytes,
            MAX_EXECUTION_DOCUMENT_BYTES,
          ) || storedBytes;
        break;
      }
      storedBytes = nextStoredBytes;
      previousNodeId = node.id;

      const outgoing = graph.outgoingEdges.get(node.id) || [];
      if (node.type === "condition") {
        const selectedHandle = output ? "true" : "false";
        currentNodeId =
          outgoing.find((edge) => edge.sourceHandle === selectedHandle)
            ?.target || null;
      } else {
        currentNodeId = outgoing[0]?.target || null;
      }
    } catch (error) {
      failed = true;
      const nodeCompletedAt = new Date();
      const safeError = safeFailure(
        isExecutionTimedOut(executionControl)
          ? executionTimeoutError()
          : error,
      );
      execution.error = { nodeId: node.id, ...safeError };
      const failedLog = makeNodeLog(
        node,
        "failed",
        nodeStartedAt,
        nodeCompletedAt,
        nodeInput,
        undefined,
        safeError,
      );
      const nextStoredBytes = appendNodeLog(
        execution,
        failedLog,
        storedBytes,
        MAX_EXECUTION_DOCUMENT_BYTES - EXECUTION_TERMINAL_RESERVE_BYTES,
      );
      if (nextStoredBytes === null) {
        const compactLog = makeNodeLog(
          node,
          "failed",
          nodeStartedAt,
          nodeCompletedAt,
          "[Omitted: aggregate storage limit]",
          undefined,
          safeError,
        );
        storedBytes =
          appendNodeLog(
            execution,
            compactLog,
            storedBytes,
            MAX_EXECUTION_DOCUMENT_BYTES,
          ) || storedBytes;
      } else {
        storedBytes = nextStoredBytes;
      }
      break;
    }
  }

  for (const node of workflow.nodes) {
    if (
      graph.reachableNodeIds.has(node.id) &&
      !executedNodeIds.has(node.id) &&
      !execution.nodeLogs.some((log) => log.nodeId === node.id)
    ) {
      const skippedAt = new Date();
      const skippedLog = makeNodeLog(
        node,
        "skipped",
        skippedAt,
        skippedAt,
        {},
        undefined,
        null,
      );
      storedBytes =
        appendNodeLog(
          execution,
          skippedLog,
          storedBytes,
          MAX_EXECUTION_DOCUMENT_BYTES,
        ) || storedBytes;
    }
  }

  if (isExecutionTimedOut(executionControl)) {
    failed = true;
    execution.error = safeFailure(executionTimeoutError());
  }
  const completedAt = new Date();
  execution.status = failed ? "Failed" : "Success";
  execution.result = sanitizeExecutionValue(context.nodes);
  execution.completedAt = completedAt;
  execution.durationMs = Math.max(
    0,
    completedAt.getTime() - startedAt.getTime(),
  );
  if (getExecutionDocumentSize(execution) > MAX_EXECUTION_DOCUMENT_BYTES) {
    execution.status = "Failed";
    execution.error = storageLimitError();
    execution.result = "[Omitted: aggregate storage limit]";
    while (
      execution.nodeLogs.length > 0 &&
      getExecutionDocumentSize(execution) > MAX_EXECUTION_DOCUMENT_BYTES
    ) {
      execution.nodeLogs.pop();
    }
  }
  await saveExecution(
    execution,
    persistExecutionGuard,
    persistExecutionUpdate,
  );
  if (execution.status === "Success" && isExecutionTimedOut(executionControl)) {
    const stale =
      typeof executionControl.isStale === "function" &&
      executionControl.isStale();
    if (stale && executionTriggerType === "schedule") {
      execution.status = "Uncertain";
      execution.error = {
        code: "EXECUTION_LEASE_LOST",
        message: "Scheduled execution lease expired",
      };
    } else {
      execution.status = "Failed";
      execution.error = safeFailure(executionTimeoutError());
    }
    await saveExecution(
      execution,
      persistExecutionGuard,
      persistExecutionUpdate,
    );
  }

  return { execution, warnings: graph.warnings };
}

export async function executeWorkflow(options) {
  const {
    executionTimeoutMs = MAX_EXECUTION_DURATION_MS,
    isStale = null,
    persistExecutionGuard = null,
    persistExecutionUpdate = null,
    ...workflowOptions
  } = options;
  if (
    !Number.isSafeInteger(executionTimeoutMs) ||
    executionTimeoutMs <= 0 ||
    executionTimeoutMs > 2_147_483_647
  ) {
    throw new RangeError("Execution timeout must be a positive integer");
  }

  const abortController = new AbortController();
  const executionControl = {
    abortController,
    deadline: performance.now() + executionTimeoutMs,
    signal: abortController.signal,
    isStale,
  };
  const timeout = setTimeout(
    () => abortController.abort(),
    executionTimeoutMs,
  );
  const state = {
    context: null,
    executionControl,
    actionStarted: false,
    warnings: [],
  };

  try {
    return await executeWorkflowInternal(
      {
        ...workflowOptions,
        persistExecutionGuard,
        persistExecutionUpdate,
      },
      state,
    );
  } catch (error) {
    const { execution, triggerInput = {} } = workflowOptions;
    if (!execution || typeof execution.save !== "function") {
      throw error;
    }

    const completedAt = new Date();
    const stale = typeof isStale === "function" && isStale();
    const outcomeUnknown =
      triggerTypeIsSchedule(workflowOptions.triggerType) &&
      (stale || state.actionStarted);
    execution.status =
      outcomeUnknown ? "Uncertain" : "Failed";
    execution.error =
      outcomeUnknown
        ? stale
          ? {
              code: "EXECUTION_LEASE_LOST",
              message: "Scheduled execution lease expired",
            }
          : {
              code: "EXECUTION_OUTCOME_UNKNOWN",
              message: "Execution persistence failed after an action may have run",
            }
        : isExecutionTimedOut(executionControl)
          ? safeFailure(executionTimeoutError())
          : execution.error || safeFailure(error);
    execution.result = state.context
      ? sanitizeExecutionValue(state.context.nodes)
      : execution.result ?? null;
    execution.input = sanitizeExecutionValue(triggerInput);
    if (!(execution.startedAt instanceof Date)) {
      execution.startedAt = completedAt;
    }
    execution.completedAt = completedAt;
    execution.durationMs = Math.max(
      0,
      completedAt.getTime() - execution.startedAt.getTime(),
    );
    await saveExecution(
      execution,
      persistExecutionGuard,
      persistExecutionUpdate,
    );
    return { execution, warnings: state.warnings };
  } finally {
    clearTimeout(timeout);
  }
}
