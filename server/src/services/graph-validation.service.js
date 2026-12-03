import { httpError } from "../utils/http-error.js";

const supportedNodeTypes = new Set(["trigger", "action", "condition"]);
const supportedTriggerTypes = new Set(["manual", "webhook"]);
const validId = /^[^\s\u0000-\u001f\u007f]{1,128}$/u;
const unsafeIds = new Set(["__proto__", "prototype", "constructor"]);

function invalidGraph(message, code = "INVALID_WORKFLOW_GRAPH", nodeId) {
  const error = httpError(400, code, message);
  if (typeof nodeId === "string") {
    error.nodeId = nodeId;
  }
  throw error;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateId(value, label) {
  if (
    typeof value !== "string" ||
    !validId.test(value) ||
    unsafeIds.has(value)
  ) {
    invalidGraph(`${label} must be a valid non-empty ID`);
  }
}

export function validateWorkflowGraph(workflow) {
  if (!isRecord(workflow) || !Array.isArray(workflow.nodes) || !Array.isArray(workflow.edges)) {
    invalidGraph("Workflow nodes and edges must be arrays");
  }

  const nodesById = new Map();
  const triggerNodes = [];

  for (const node of workflow.nodes) {
    if (!isRecord(node)) {
      invalidGraph("Workflow nodes must be objects");
    }
    validateId(node.id, "Node ID");
    if (nodesById.has(node.id)) {
      invalidGraph(`Duplicate node ID: ${node.id}`, "INVALID_WORKFLOW_GRAPH", node.id);
    }
    if (!supportedNodeTypes.has(node.type)) {
      invalidGraph(`Unsupported node type for node ${node.id}`, "INVALID_WORKFLOW_GRAPH", node.id);
    }
    nodesById.set(node.id, node);
    if (node.type === "trigger") {
      triggerNodes.push(node);
    }
  }

  if (triggerNodes.length !== 1) {
    invalidGraph("Workflow must contain exactly one Trigger node");
  }

  const triggerNode = triggerNodes[0];
  const triggerConfig = triggerNode.data?.config;
  if (!isRecord(triggerConfig) || typeof triggerConfig.triggerType !== "string") {
    invalidGraph("Trigger configuration must specify a trigger type");
  }
  if (triggerConfig.triggerType === "schedule") {
    invalidGraph(
      "Schedule triggers cannot execute in this milestone",
      "UNSUPPORTED_TRIGGER_TYPE",
    );
  }
  if (!supportedTriggerTypes.has(triggerConfig.triggerType)) {
    invalidGraph("Trigger type must be manual or webhook");
  }

  const edgeIds = new Set();
  const incomingCounts = new Map();
  const outgoingCounts = new Map();
  const outgoingEdges = new Map();

  for (const edge of workflow.edges) {
    if (!isRecord(edge)) {
      invalidGraph("Workflow edges must be objects");
    }
    validateId(edge.id, "Edge ID");
    validateId(edge.source, "Edge source");
    validateId(edge.target, "Edge target");
    if (edgeIds.has(edge.id)) {
      invalidGraph(`Duplicate edge ID: ${edge.id}`);
    }
    edgeIds.add(edge.id);

    const source = nodesById.get(edge.source);
    const target = nodesById.get(edge.target);
    if (!source || !target) {
      invalidGraph(`Edge ${edge.id} references a missing node`);
    }
    if (edge.source === edge.target) {
      invalidGraph(`Edge ${edge.id} cannot connect a node to itself`);
    }
    if (target.type === "trigger") {
      invalidGraph("Trigger nodes cannot have incoming edges");
    }
    if (edge.targetHandle != null) {
      invalidGraph(`Edge ${edge.id} has an unsupported target handle`);
    }

    if (source.type === "condition") {
      if (!["true", "false"].includes(edge.sourceHandle)) {
        invalidGraph(
          `Condition edge ${edge.id} must use a true or false source handle`,
        );
      }
      const branchKey = `${edge.source}:${edge.sourceHandle}`;
      if (outgoingCounts.has(branchKey)) {
        invalidGraph(`Condition node ${source.id} has a duplicate branch edge`);
      }
      outgoingCounts.set(branchKey, 1);
    } else {
      if (edge.sourceHandle != null) {
        invalidGraph(`Edge ${edge.id} has an unsupported source handle`);
      }
      const sourceCount = outgoingCounts.get(edge.source) || 0;
      if (sourceCount >= 1) {
        invalidGraph(`Node ${source.id} has more than one outgoing edge`);
      }
      outgoingCounts.set(edge.source, sourceCount + 1);
    }

    const targetCount = incomingCounts.get(edge.target) || 0;
    if (targetCount >= 1) {
      invalidGraph(`Node ${target.id} has more than one incoming edge`);
    }
    incomingCounts.set(edge.target, targetCount + 1);

    if (!outgoingEdges.has(edge.source)) {
      outgoingEdges.set(edge.source, []);
    }
    outgoingEdges.get(edge.source).push(edge);
  }

  const indegrees = new Map(
    [...nodesById.keys()].map((nodeId) => [
      nodeId,
      incomingCounts.get(nodeId) || 0,
    ]),
  );
  const pending = [...indegrees]
    .filter(([, indegree]) => indegree === 0)
    .map(([nodeId]) => nodeId);
  let visitedCount = 0;

  while (pending.length > 0) {
    const nodeId = pending.pop();
    visitedCount += 1;
    for (const edge of outgoingEdges.get(nodeId) || []) {
      const nextIndegree = indegrees.get(edge.target) - 1;
      indegrees.set(edge.target, nextIndegree);
      if (nextIndegree === 0) {
        pending.push(edge.target);
      }
    }
  }

  if (visitedCount !== nodesById.size) {
    invalidGraph("Workflow graph cannot contain cycles");
  }

  const reachableNodeIds = new Set();
  const reachablePending = [triggerNode.id];
  while (reachablePending.length > 0) {
    const nodeId = reachablePending.pop();
    if (reachableNodeIds.has(nodeId)) {
      continue;
    }
    reachableNodeIds.add(nodeId);
    for (const edge of outgoingEdges.get(nodeId) || []) {
      reachablePending.push(edge.target);
    }
  }

  const unreachableNodes = workflow.nodes.filter(
    (node) => !reachableNodeIds.has(node.id),
  );

  return {
    nodesById,
    outgoingEdges,
    triggerNode,
    triggerType: triggerConfig.triggerType,
    reachableNodeIds,
    unreachableNodes,
    warnings: unreachableNodes.map((node) => ({
      code: "UNREACHABLE_NODE",
      nodeId: node.id,
    })),
  };
}
