import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createSchedule,
  cancelSchedule,
  deleteSchedule,
  getExecution,
  listExecutions,
  listSchedules,
  setScheduleActivation,
  updateSchedule,
} from "../src/services/workflowService.js";

test("schedule service uses the existing list, create, update and lifecycle endpoints", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({
      path: new URL(url).pathname,
      search: new URL(url).search,
      method: options.method || "GET",
      body: options.body,
    });
    return options.method === "DELETE"
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
  };

  try {
    await listSchedules("workflow/1", { page: 2, limit: 3 });
    await listSchedules("workflow/2");
    await createSchedule("workflow/1", { type: "daily" });
    await updateSchedule("workflow/1", "schedule/2", { time: "09:30" });
    await setScheduleActivation("workflow/1", "schedule/2", false);
    await setScheduleActivation("workflow/1", "schedule/2", true);
    await cancelSchedule("workflow/1", "schedule/2");
    await deleteSchedule("workflow/1", "schedule/2");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(
    requests.map(({ path, method }) => [path, method]),
    [
      ["/api/workflows/workflow%2F1/schedules", "GET"],
      ["/api/workflows/workflow%2F2/schedules", "GET"],
      ["/api/workflows/workflow%2F1/schedules", "POST"],
      ["/api/workflows/workflow%2F1/schedules/schedule%2F2", "PATCH"],
      ["/api/workflows/workflow%2F1/schedules/schedule%2F2/pause", "POST"],
      ["/api/workflows/workflow%2F1/schedules/schedule%2F2/resume", "POST"],
      ["/api/workflows/workflow%2F1/schedules/schedule%2F2/cancel", "POST"],
      ["/api/workflows/workflow%2F1/schedules/schedule%2F2", "DELETE"],
    ],
  );
  assert.equal(requests[0].search, "?page=2&limit=3");
  assert.equal(requests[1].search, "");
  assert.equal(requests[2].body, JSON.stringify({ type: "daily" }));
  assert.equal(requests[3].body, JSON.stringify({ time: "09:30" }));
});

test("execution history service uses workflow pagination and execution detail endpoints", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({
      path: new URL(url).pathname,
      search: new URL(url).search,
      method: options.method || "GET",
    });
    return new Response(JSON.stringify({ data: { ok: true } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    await listExecutions("workflow/1", { page: 2, limit: 10 });
    await getExecution("execution/2");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(requests, [
    {
      path: "/api/workflows/workflow%2F1/executions",
      search: "?page=2&limit=10",
      method: "GET",
    },
    {
      path: "/api/executions/execution%2F2",
      search: "",
      method: "GET",
    },
  ]);
});
