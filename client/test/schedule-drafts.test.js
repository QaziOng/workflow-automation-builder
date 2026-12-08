import assert from "node:assert/strict";
import { test } from "node:test";

import { commitScheduleDrafts } from "../src/utils/schedule-drafts.js";

test("schedule drafts are committed sequentially only when requested", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const committed = [];
  const changes = [
    { key: "draft-1", operation: "create", details: { name: "New" } },
    {
      key: "schedule-1",
      operation: "update",
      details: { name: "Updated" },
    },
    { key: "schedule-2", operation: "delete" },
  ];
  globalThis.fetch = async (url, options) => {
    requests.push({
      path: new URL(url).pathname,
      method: options.method || "GET",
      body: options.body,
    });
    return options.method === "DELETE"
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify({ data: { _id: "saved-schedule" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
  };

  try {
    assert.equal(requests.length, 0);
    await commitScheduleDrafts("workflow-1", changes, (change, result) => {
      committed.push([change.key, result?._id || null]);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(
    requests.map(({ path, method }) => [path, method]),
    [
      ["/api/workflows/workflow-1/schedules", "POST"],
      ["/api/workflows/workflow-1/schedules/schedule-1", "PATCH"],
      ["/api/workflows/workflow-1/schedules/schedule-2", "DELETE"],
    ],
  );
  assert.deepEqual(committed, [
    ["draft-1", "saved-schedule"],
    ["schedule-1", "saved-schedule"],
    ["schedule-2", null],
  ]);
  assert.equal(requests[0].body, JSON.stringify({ name: "New" }));
  assert.equal(requests[1].body, JSON.stringify({ name: "Updated" }));
});
