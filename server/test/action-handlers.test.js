import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import transporter from "../src/config/mail.config.js";
import {
  createApiRequestHandler,
  resolvePublicDestination,
} from "../src/services/action-handlers/api-request.handler.js";
import { delayActionHandler } from "../src/services/action-handlers/delay.handler.js";
import { emailActionHandler } from "../src/services/action-handlers/email.handler.js";
import workflowActionHandlers from "../src/services/action-handlers.js";
import { createExecutionContext } from "../src/services/execution-context.service.js";
import { executeWorkflow } from "../src/services/execution.service.js";

function actionNode(actionType, config = {}) {
  return {
    id: actionType,
    type: "action",
    data: { config: { actionType, ...config } },
  };
}

function executionRecord(onSave) {
  return {
    nodeLogs: [],
    async save() {
      onSave?.(this);
    },
  };
}

function apiResponse({
  statusCode = 200,
  headers = { "content-type": "application/json" },
  body = Buffer.from('{"ok":true}'),
} = {}) {
  return { statusCode, headers, body };
}

async function withSmtpEnvironment(callback) {
  const original = {
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    SMTP_FROM: process.env.SMTP_FROM,
  };
  process.env.SMTP_USER = "smtp-user@example.com";
  process.env.SMTP_PASS = "private-smtp-password";
  process.env.SMTP_FROM = "workflow@example.com";
  try {
    await callback();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test("Email handler sends a dynamic message without returning SMTP details", async () => {
  await withSmtpEnvironment(async () => {
    const originalSendMail = transporter.sendMail;
    let message;
    transporter.sendMail = async (options) => {
      message = options;
      return { messageId: "provider-response-with-secrets" };
    };
    try {
      const result = await emailActionHandler({
        node: actionNode("email", {
          recipient: "{{trigger.payload.customer.email}}",
          subject: "Order {{nodes.previous.orderId}}",
          body: "Hello {{trigger.payload.customer.name}}",
        }),
        context: {
          trigger: {
            type: "manual",
            payload: {
              customer: {
                email: "person@example.com",
                name: "Riley",
              },
            },
          },
          nodes: { previous: { orderId: 42 } },
        },
      });

      assert.deepEqual(result, { sent: true });
      assert.deepEqual(message, {
        from: "workflow@example.com",
        to: "person@example.com",
        subject: "Order 42",
        text: "Hello Riley",
      });
    } finally {
      transporter.sendMail = originalSendMail;
    }
  });
});

test("Email handler does not start delivery after the execution deadline", async () => {
  await withSmtpEnvironment(async () => {
    const originalSendMail = transporter.sendMail;
    let sendAttempted = false;
    const controller = new AbortController();
    controller.abort();
    transporter.sendMail = async () => {
      sendAttempted = true;
    };
    try {
      await assert.rejects(
        emailActionHandler({
          node: actionNode("email", {
            recipient: "person@example.com",
            subject: "Hello",
            body: "Message",
          }),
          context: createExecutionContext("manual"),
          signal: controller.signal,
        }),
        { code: "EXECUTION_TIMEOUT" },
      );
      assert.equal(sendAttempted, false);
    } finally {
      transporter.sendMail = originalSendMail;
    }
  });
});

test("Email handler validates configuration and hides SMTP errors", async () => {
  await withSmtpEnvironment(async () => {
    const originalSendMail = transporter.sendMail;
    transporter.sendMail = async () => {
      throw new Error("SMTP password private-smtp-password");
    };
    try {
      await assert.rejects(
        emailActionHandler({
          node: actionNode("email", {
            recipient: "person@example.com\r\nBcc: other@example.com",
            subject: "Hello",
            body: "Message",
          }),
          context: createExecutionContext("manual"),
        }),
        { code: "INVALID_EMAIL_CONFIGURATION" },
      );

      await assert.rejects(
        emailActionHandler({
          node: actionNode("email", {
            recipient: "person@example.com",
            subject: "Hello",
            body: "Message",
          }),
          context: createExecutionContext("manual"),
        }),
        (error) => {
          assert.equal(error.code, "EMAIL_SEND_FAILED");
          assert.equal(error.message, "Email could not be sent");
          assert.equal(error.message.includes("private-smtp-password"), false);
          return true;
        },
      );
    } finally {
      transporter.sendMail = originalSendMail;
    }
  });
});

test("Email handler fails safely when SMTP credentials are missing", async () => {
  const original = {
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
  };
  const originalSendMail = transporter.sendMail;
  let sendAttempted = false;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  transporter.sendMail = async () => {
    sendAttempted = true;
  };
  try {
    await assert.rejects(
      emailActionHandler({
        node: actionNode("email", {
          recipient: "person@example.com",
          subject: "Hello",
          body: "Message",
        }),
        context: createExecutionContext("manual"),
      }),
      { code: "EMAIL_SMTP_NOT_CONFIGURED" },
    );
    assert.equal(sendAttempted, false);
  } finally {
    transporter.sendMail = originalSendMail;
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});

test("SMTP transport has bounded timeouts", () => {
  assert.equal(transporter.options.connectionTimeout > 0, true);
  assert.equal(transporter.options.greetingTimeout > 0, true);
  assert.equal(transporter.options.socketTimeout > 0, true);
  assert.equal(transporter.options.connectionTimeout <= 10_000, true);
  assert.equal(transporter.options.greetingTimeout <= 10_000, true);
  assert.equal(transporter.options.socketTimeout <= 30_000, true);
});

test("API Request resolves dynamic URL, headers, and typed body values", async () => {
  const requests = [];
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async (request) => {
      requests.push(request);
      return apiResponse();
    },
  });

  const result = await handler({
    node: actionNode("apiRequest", {
      url: "https://api.example.com/orders/{{trigger.payload.orderId}}",
      method: "POST",
      headers: { Authorization: "Bearer {{trigger.payload.apiToken}}" },
      body: {
        customerId: "{{trigger.payload.customerId}}",
        previousCount: "{{nodes.previous.count}}",
      },
    }),
    context: {
      trigger: {
        type: "manual",
        payload: { orderId: 7, apiToken: "private-token", customerId: 12 },
      },
      nodes: { previous: { count: 5 } },
    },
  });

  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true });
  assert.equal(requests[0].url.href, "https://api.example.com/orders/7");
  assert.equal(requests[0].headers.authorization, "Bearer private-token");
  assert.deepEqual(JSON.parse(requests[0].body), {
    customerId: 12,
    previousCount: 5,
  });
});

test("API Request uses the pinned HTTP transport against a local mock server", async () => {
  let received;
  const server = createServer((request, response) => {
    if (request.url === "/slow") {
      request.on("close", () => {
        received.slowRequestClosed = true;
      });
      return;
    }

    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      received = {
        method: request.method,
        url: request.url,
        body: Buffer.concat(chunks).toString("utf8"),
      };
      response.writeHead(200, { "content-type": "application/json" });
      response.end('{"mocked":true}');
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const { port } = server.address();
    const handler = createApiRequestHandler({
      resolveDestination: async () => ({ address: "127.0.0.1", family: 4 }),
    });
    const result = await handler({
      node: actionNode("apiRequest", {
        url: `http://api.example.com:${port}/mock`,
        method: "POST",
        body: { value: "local only" },
      }),
      context: createExecutionContext("manual"),
    });
    assert.deepEqual(result.body, { mocked: true });
    assert.deepEqual(received, {
      method: "POST",
      url: "/mock",
      body: '{"value":"local only"}',
    });

    await assert.rejects(
      createApiRequestHandler({
        resolveDestination: async () => ({
          address: "127.0.0.1",
          family: 4,
        }),
        timeoutMs: 20,
      })({
        node: actionNode("apiRequest", {
          url: `http://api.example.com:${port}/slow`,
          method: "GET",
        }),
        context: createExecutionContext("manual"),
      }),
      { code: "API_REQUEST_TIMEOUT" },
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("API Request accepts every supported method and rejects unresolved fields", async () => {
  const methods = [];
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async ({ method }) => {
      methods.push(method);
      return apiResponse();
    },
  });
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
    await handler({
      node: actionNode("apiRequest", {
        url: "https://api.example.com",
        method,
      }),
      context: createExecutionContext("manual"),
    });
  }
  assert.deepEqual(methods, ["GET", "POST", "PUT", "PATCH", "DELETE"]);

  await assert.rejects(
    handler({
      node: actionNode("apiRequest", {
        url: "https://api.example.com/{{trigger.payload.missing}}",
        method: "GET",
      }),
      context: createExecutionContext("manual"),
    }),
    { code: "INVALID_API_REQUEST_CONFIGURATION" },
  );
});

test("API Request rejects internal destinations before making a request", async () => {
  let requests = 0;
  const handler = createApiRequestHandler({
    request: async () => {
      requests += 1;
      return apiResponse();
    },
  });

  await assert.rejects(
    handler({
      node: actionNode("apiRequest", {
        url: "http://127.0.0.1/admin",
        method: "GET",
      }),
      context: createExecutionContext("manual"),
    }),
    { code: "API_DESTINATION_BLOCKED" },
  );
  await assert.rejects(
    resolvePublicDestination(
      new URL("https://api.example.com"),
      async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.12", family: 4 },
      ],
    ),
    { code: "API_DESTINATION_BLOCKED" },
  );
  await assert.rejects(
    resolvePublicDestination(new URL("http://[::1]/")),
    { code: "API_DESTINATION_BLOCKED" },
  );
  assert.equal(requests, 0);
});

test("API Request revalidates redirect destinations", async () => {
  let requests = 0;
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async () => {
      requests += 1;
      return apiResponse({
        statusCode: 302,
        headers: { location: "http://127.0.0.1/private" },
        body: Buffer.alloc(0),
      });
    },
  });

  await assert.rejects(
    handler({
      node: actionNode("apiRequest", {
        url: "https://api.example.com/start",
        method: "GET",
      }),
      context: createExecutionContext("manual"),
    }),
    { code: "API_DESTINATION_BLOCKED" },
  );
  assert.equal(requests, 1);
});

test("API Request removes credentials on cross-origin redirects", async () => {
  const requests = [];
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async (request) => {
      requests.push(request);
      return requests.length === 1
        ? apiResponse({
            statusCode: 302,
            headers: { location: "https://other.example.net/next" },
            body: Buffer.alloc(0),
          })
        : apiResponse();
    },
  });

  await handler({
    node: actionNode("apiRequest", {
      url: "https://api.example.com/start",
      method: "GET",
      headers: {
        Authorization: "Bearer private-token",
        "X-Api-Key": "private-api-key",
        "X-ApiSecret": "private-custom-secret",
        "X-SignatureKey": "private-signature-key",
        "X-Session": "private-session",
        Accept: "application/json",
        "Accept-Language": "en-US",
        "Content-Type": "application/json",
        Range: "bytes=0-99",
      },
    }),
    context: createExecutionContext("manual"),
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers.authorization, "Bearer private-token");
  assert.equal(Object.hasOwn(requests[1].headers, "authorization"), false);
  assert.equal(Object.hasOwn(requests[1].headers, "x-api-key"), false);
  assert.equal(Object.hasOwn(requests[1].headers, "x-apisecret"), false);
  assert.equal(Object.hasOwn(requests[1].headers, "x-signaturekey"), false);
  assert.equal(Object.hasOwn(requests[1].headers, "x-session"), false);
  assert.equal(requests[1].headers.accept, "application/json");
  assert.equal(requests[1].headers["accept-language"], "en-US");
  assert.equal(requests[1].headers["content-type"], "application/json");
  assert.equal(requests[1].headers.range, "bytes=0-99");
});

test("API Request retains headers on same-origin redirects", async () => {
  const requests = [];
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async (request) => {
      requests.push(request);
      return requests.length === 1
        ? apiResponse({
            statusCode: 302,
            headers: { location: "/next" },
            body: Buffer.alloc(0),
          })
        : apiResponse();
    },
  });

  await handler({
    node: actionNode("apiRequest", {
      url: "https://api.example.com/start",
      method: "GET",
      headers: {
        Authorization: "Bearer same-origin-token",
        "X-ApiSecret": "same-origin-secret",
      },
    }),
    context: createExecutionContext("manual"),
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers.authorization, "Bearer same-origin-token");
  assert.equal(requests[1].headers["x-apisecret"], "same-origin-secret");
});

test("API Request enforces redirect limits", async () => {
  let requests = 0;
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async () => {
      requests += 1;
      return apiResponse({
        statusCode: 302,
        headers: { location: "https://api.example.com/next" },
        body: Buffer.alloc(0),
      });
    },
  });

  await assert.rejects(
    handler({
      node: actionNode("apiRequest", {
        url: "https://api.example.com/start",
        method: "GET",
      }),
      context: createExecutionContext("manual"),
    }),
    { code: "API_REDIRECT_LIMIT" },
  );
  assert.equal(requests, 6);
});

test("API Request blocks private IPv4 and IPv6 DNS answers", async () => {
  for (const address of [
    { address: "10.0.0.12", family: 4 },
    { address: "::1", family: 6 },
    { address: "fe80::1", family: 6 },
    { address: "fd00::1", family: 6 },
    { address: "::ffff:127.0.0.1", family: 6 },
  ]) {
    await assert.rejects(
      resolvePublicDestination(
        new URL("https://api.example.com"),
        async () => [address],
      ),
      { code: "API_DESTINATION_BLOCKED" },
    );
  }
});

test("API Request blocks IPv6 loopback, link-local, unique-local, and mapped addresses", async () => {
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async () => apiResponse(),
  });

  for (const url of [
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[fd00::1]/",
    "http://[::ffff:127.0.0.1]/",
  ]) {
    await assert.rejects(
      handler({
        node: actionNode("apiRequest", { url, method: "GET" }),
        context: createExecutionContext("manual"),
      }),
      { code: "API_DESTINATION_BLOCKED" },
    );
  }
});

test("API Request reports safe HTTP, network, invalid-response, and timeout errors", async () => {
  const config = {
    url: "https://api.example.com",
    method: "GET",
  };
  const context = createExecutionContext("manual");
  const handlerFor = (request, timeoutMs) =>
    createApiRequestHandler({
      resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
      request,
      timeoutMs,
    });

  await assert.rejects(
    handlerFor(
      async () => apiResponse({ statusCode: 503 }),
      100,
    )({ node: actionNode("apiRequest", config), context }),
    { code: "API_HTTP_ERROR" },
  );
  await assert.rejects(
    handlerFor(async () => {
      throw new Error("provider leaked credential");
    }, 100)({ node: actionNode("apiRequest", config), context }),
    (error) => {
      assert.equal(error.code, "API_REQUEST_FAILED");
      assert.equal(error.message.includes("credential"), false);
      return true;
    },
  );
  await assert.rejects(
    handlerFor(
      async () =>
        apiResponse({
          headers: { "content-type": "application/json" },
          body: Buffer.from("{invalid"),
        }),
      100,
    )({ node: actionNode("apiRequest", config), context }),
    { code: "API_INVALID_RESPONSE" },
  );
  await assert.rejects(
    handlerFor(
      async () => ({ statusCode: 200, headers: {}, body: "not a buffer" }),
      100,
    )({ node: actionNode("apiRequest", config), context }),
    { code: "API_INVALID_RESPONSE" },
  );
  await assert.rejects(
    handlerFor(
      async () =>
        apiResponse({
          headers: {},
          body: Buffer.alloc(1024 * 1024 + 1),
        }),
      100,
    )({ node: actionNode("apiRequest", config), context }),
    { code: "API_RESPONSE_TOO_LARGE" },
  );
  await assert.rejects(
    handlerFor(
      ({ signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            { once: true },
          );
        }),
      10,
    )({ node: actionNode("apiRequest", config), context }),
    { code: "API_REQUEST_TIMEOUT" },
  );
});

test("API Request aborts active network work when the execution deadline expires", async () => {
  let requestAborted = false;
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({
      address: "93.184.216.34",
      family: 4,
    }),
    request: ({ signal }) =>
      new Promise((resolve, reject) => {
        const abort = () => {
          requestAborted = true;
          reject(new Error("aborted"));
        };
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) {
          abort();
        }
      }),
  });
  const result = await executeWorkflow({
    workflow: {
      name: "API timeout",
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "manual" } },
        },
        {
          ...actionNode("apiRequest", {
            url: "https://api.example.com",
            method: "GET",
          }),
          id: "request",
        },
      ],
      edges: [{ id: "edge", source: "trigger", target: "request" }],
    },
    execution: executionRecord(),
    executionTimeoutMs: 30,
    actionHandlers: new Map([["apiRequest", handler]]),
  });

  assert.equal(result.execution.status, "Failed");
  assert.equal(result.execution.error.code, "EXECUTION_TIMEOUT");
  assert.equal(requestAborted, true);
});

test("API response headers and execution output are redacted before persistence", async () => {
  const handler = createApiRequestHandler({
    resolveDestination: async () => ({ address: "93.184.216.34", family: 4 }),
    request: async () =>
      apiResponse({
        headers: {
          "content-type": "application/json",
          authorization: "Bearer response-secret",
          location: "https://api.example.com/?token=url-secret",
        },
        body: Buffer.from('{"password":"body-secret","ok":true}'),
      }),
  });
  const workflow = {
    name: "API test",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "manual" } },
      },
      {
        ...actionNode("apiRequest", {
          url: "https://api.example.com",
          method: "GET",
          headers: {
            Authorization: "Bearer {{trigger.payload.token}}",
            "X-Session": "{{trigger.payload.session}}",
          },
        }),
        id: "request",
      },
    ],
    edges: [{ id: "edge", source: "trigger", target: "request" }],
  };
  const execution = executionRecord();
  const result = await executeWorkflow({
    workflow,
    execution,
    triggerInput: { token: "request-secret", session: "session-secret" },
    actionHandlers: new Map([["apiRequest", handler]]),
  });

  const stored = JSON.stringify(result.execution);
  for (const secret of [
    "response-secret",
    "url-secret",
    "body-secret",
    "request-secret",
    "session-secret",
  ]) {
    assert.equal(stored.includes(secret), false);
  }
  assert.equal(result.execution.result.request.body.password, "[REDACTED]");
  assert.equal(
    result.execution.result.request.headers.authorization,
    "[REDACTED]",
  );
  assert.equal(result.execution.result.request.headers["content-type"], "[REDACTED]");
  assert.equal(result.execution.result.request.headers.location, "[REDACTED]");
});

test("Delay validates limits and runs through the default handler registry", async () => {
  assert.deepEqual(
    await delayActionHandler({
      node: actionNode("delay", { duration: "1", unit: "milliseconds" }),
    }),
    { delayedMs: 1 },
  );
  await assert.rejects(
    delayActionHandler({
      node: actionNode("delay", { duration: 60_001, unit: "milliseconds" }),
    }),
    { code: "INVALID_DELAY_CONFIGURATION" },
  );
  await assert.rejects(
    delayActionHandler({
      node: actionNode("delay", { duration: "1 second", unit: "seconds" }),
    }),
    { code: "INVALID_DELAY_CONFIGURATION" },
  );

  let delayFinished = false;
  const timerTick = new Promise((resolve) => setTimeout(resolve, 0));
  const activeDelay = delayActionHandler({
    node: actionNode("delay", { duration: 25, unit: "milliseconds" }),
  }).then(() => {
    delayFinished = true;
  });
  await timerTick;
  assert.equal(delayFinished, false);
  await activeDelay;

  assert.deepEqual([...workflowActionHandlers.keys()].sort(), [
    "apiRequest",
    "delay",
    "email",
  ]);
  const workflow = {
    name: "Delay test",
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        data: { config: { triggerType: "manual" } },
      },
      {
        ...actionNode("delay", { duration: 0, unit: "milliseconds" }),
        id: "wait",
      },
    ],
    edges: [{ id: "edge", source: "trigger", target: "wait" }],
  };
  const result = await executeWorkflow({
    workflow,
    execution: executionRecord(),
  });
  assert.equal(result.execution.status, "Success");
  assert.deepEqual(result.execution.result.wait, { delayedMs: 0 });
});

test("Delay stops at the remaining shared execution deadline", async () => {
  const savedStatuses = [];
  const result = await executeWorkflow({
    workflow: {
      name: "Delay timeout",
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          data: { config: { triggerType: "manual" } },
        },
        {
          ...actionNode("delay", { duration: 5_000, unit: "milliseconds" }),
          id: "wait",
        },
      ],
      edges: [{ id: "edge", source: "trigger", target: "wait" }],
    },
    execution: executionRecord((saved) => savedStatuses.push(saved.status)),
    executionTimeoutMs: 30,
  });

  assert.equal(result.execution.status, "Failed");
  assert.equal(result.execution.error.code, "EXECUTION_TIMEOUT");
  assert.equal(result.execution.nodeLogs.find(({ nodeId }) => nodeId === "wait").status, "failed");
  assert.deepEqual(savedStatuses, ["Running", "Failed"]);
});
