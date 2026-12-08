import assert from "node:assert/strict";
import { test } from "node:test";

import { apiRequest } from "../src/services/apiClient.js";

test("only invalid session responses notify the auth provider", async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const events = [];
  let errorCode = "INVALID_TOKEN";
  globalThis.window = {
    dispatchEvent(event) {
      events.push(event.type);
    },
  };
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: { code: errorCode, message: "Authentication is required" },
      }),
      {
        status: 401,
        headers: { "Content-Type": "application/json" },
      },
    );

  try {
    await assert.rejects(apiRequest("/workflows"), { status: 401 });
    assert.deepEqual(events, ["auth:unauthorized"]);
    events.length = 0;
    errorCode = "INVALID_CREDENTIALS";
    await assert.rejects(apiRequest("/auth/login"), { status: 401 });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }

  assert.deepEqual(events, []);
});
