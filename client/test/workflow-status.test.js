import assert from "node:assert/strict";
import { test } from "node:test";

import { getWorkflowTriggerStatus } from "../src/utils/workflow-status.js";

function workflow(triggerType, active = false) {
  return {
    active,
    nodes: [
      { type: "trigger", data: { config: { triggerType } } },
    ],
  };
}

test("shows Manual without an activation state", () => {
  assert.deepEqual(getWorkflowTriggerStatus(workflow("manual", true), []), {
    label: "Manual",
    active: null,
  });
});

test("shows webhook activation from the workflow state", () => {
  assert.deepEqual(getWorkflowTriggerStatus(workflow("webhook", true), []), {
    label: "Webhook active",
    active: true,
  });
  assert.deepEqual(getWorkflowTriggerStatus(workflow("webhook"), []), {
    label: "Webhook inactive",
    active: false,
  });
});

test("shows schedule activation only when a schedule is active", () => {
  assert.deepEqual(
    getWorkflowTriggerStatus(workflow("schedule"), [
      { status: "paused", active: true },
      { status: "active" },
    ]),
    { label: "Schedule active", active: true },
  );
  assert.deepEqual(
    getWorkflowTriggerStatus(workflow("schedule"), [
      { status: "completed", active: true },
    ]),
    { label: "Schedule inactive", active: false },
  );
  assert.deepEqual(getWorkflowTriggerStatus(workflow("schedule"), null), {
    label: "Schedule",
    active: null,
  });
});
