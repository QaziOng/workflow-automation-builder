import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { resolveDynamicValue } from "../execution-context.service.js";
import { sanitizeExecutionValue } from "../execution-data.service.js";
import { httpError } from "../../utils/http-error.js";

const supportedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const MAX_REQUEST_BODY_BYTES = 1024 * 1024;
const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 10_000;
const safeApiErrorCodes = new Set([
  "API_DESTINATION_BLOCKED",
  "API_HTTP_ERROR",
  "API_INVALID_REDIRECT",
  "API_INVALID_RESPONSE",
  "API_REDIRECT_LIMIT",
  "API_REQUEST_TIMEOUT",
  "API_RESPONSE_TOO_LARGE",
  "INVALID_API_REQUEST_CONFIGURATION",
]);
const forbiddenHeaders = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);
const crossOriginRedirectHeaderAllowlist = new Set([
  "accept",
  "accept-language",
  "content-type",
  "range",
]);

const blockedIpv4 = new BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
]) {
  blockedIpv4.addSubnet(subnet, prefix, "ipv4");
}

const allowedIpv6 = new BlockList();
allowedIpv6.addSubnet("2000::", 3, "ipv6");
const blockedIpv6 = new BlockList();
for (const [subnet, prefix] of [
  ["::1", 128],
  ["::", 128],
  ["fe80::", 10],
  ["fc00::", 7],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3ffe::", 16],
  ["3fff::", 20],
]) {
  blockedIpv6.addSubnet(subnet, prefix, "ipv6");
}

function requestError(statusCode, code, message) {
  return httpError(statusCode, code, message);
}

function invalidConfiguration() {
  return requestError(
    400,
    "INVALID_API_REQUEST_CONFIGURATION",
    "API request configuration is invalid",
  );
}

function destinationBlocked() {
  return requestError(
    400,
    "API_DESTINATION_BLOCKED",
    "API request destination is not allowed",
  );
}

function normalizeHostname(hostname) {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
}

function isPublicAddress(address, family = isIP(address)) {
  if (family === 4) {
    return !blockedIpv4.check(address, "ipv4");
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith("::ffff:")) {
      const ipv4 = normalized.slice("::ffff:".length);
      if (isIP(ipv4) === 4) {
        return isPublicAddress(ipv4, 4);
      }
    }
  }
  return (
    family === 6 &&
    allowedIpv6.check(address, "ipv6") &&
    !blockedIpv6.check(address, "ipv6")
  );
}

function validateUrl(url) {
  if (
    !(url instanceof URL) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw destinationBlocked();
  }

  const hostname = normalizeHostname(url.hostname);
  if (
    !hostname ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid|example|home\.arpa)$/.test(
      hostname,
    )
  ) {
    throw destinationBlocked();
  }

  const family = isIP(hostname);
  if (family && !isPublicAddress(hostname, family)) {
    throw destinationBlocked();
  }
  return { hostname, family };
}

export async function resolvePublicDestination(url, lookupAddresses = lookup) {
  const { hostname, family } = validateUrl(url);
  if (family) {
    return { address: hostname, family };
  }

  const addresses = await lookupAddresses(hostname, {
    all: true,
    verbatim: true,
  });
  if (
    addresses.length === 0 ||
    addresses.some(({ address, family: addressFamily }) =>
      !isPublicAddress(address, addressFamily),
    )
  ) {
    throw destinationBlocked();
  }
  return addresses[0];
}

function resolveConfigValue(value, context) {
  try {
    return resolveDynamicValue(value, context);
  } catch {
    throw invalidConfiguration();
  }
}

function getRequestUrl(value, context) {
  const resolved = resolveConfigValue(value, context);
  if (
    typeof resolved !== "string" ||
    !resolved.trim() ||
    resolved.length > 2048
  ) {
    throw invalidConfiguration();
  }

  let url;
  try {
    url = new URL(resolved);
  } catch {
    throw invalidConfiguration();
  }
  validateUrl(url);
  return url;
}

function getHeaders(value, context) {
  if (value === undefined || value === null) {
    return {};
  }
  if (
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw invalidConfiguration();
  }

  const entries = Object.entries(value);
  if (entries.length > 100) {
    throw invalidConfiguration();
  }
  const headers = Object.create(null);
  for (const [name, rawValue] of entries) {
    const key = name.toLowerCase();
    if (
      !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) ||
      forbiddenHeaders.has(key) ||
      Object.hasOwn(headers, key)
    ) {
      throw invalidConfiguration();
    }

    const headerValue = resolveConfigValue(rawValue, context);
    if (
      typeof headerValue !== "string" ||
      /[\r\n]/.test(headerValue) ||
      Buffer.byteLength(headerValue, "utf8") > 8192
    ) {
      throw invalidConfiguration();
    }
    headers[key] = headerValue;
  }
  return headers;
}

function getRequestBody(value, headers, context) {
  if (value === undefined) {
    return null;
  }

  const resolved = resolveConfigValue(value, context);
  let body;
  try {
    body = typeof resolved === "string" ? resolved : JSON.stringify(resolved);
  } catch {
    throw invalidConfiguration();
  }
  if (
    typeof body !== "string" ||
    Buffer.byteLength(body, "utf8") > MAX_REQUEST_BODY_BYTES
  ) {
    throw invalidConfiguration();
  }
  if (!Object.hasOwn(headers, "content-type")) {
    headers["content-type"] =
      typeof resolved === "string" ? "text/plain; charset=utf-8" : "application/json";
  }
  return body;
}

function throwIfTimedOut(signal) {
  if (signal.aborted) {
    throw requestError(504, "API_REQUEST_TIMEOUT", "API request timed out");
  }
}

function pinnedLookup(destination) {
  return (_hostname, options, callback) => {
    if (typeof options === "function") {
      callback = options;
      options = {};
    }
    if (options?.all) {
      callback(null, [destination]);
    } else {
      callback(null, destination.address, destination.family);
    }
  };
}

function sendPinnedRequest({ url, method, headers, body, destination, signal }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    let settled = false;
    let responseBytes = 0;
    const chunks = [];
    let request;
    const finish = (error, value) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener("abort", abort);
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };
    const abort = () => {
      const error = requestError(
        504,
        "API_REQUEST_TIMEOUT",
        "API request timed out",
      );
      finish(error);
      request?.destroy(error);
    };

    try {
      request = transport.request(
        url,
        {
          agent: false,
          headers,
          lookup: pinnedLookup(destination),
          maxHeaderSize: 16 * 1024,
          method,
        },
        (incomingResponse) => {
          incomingResponse.on("data", (chunk) => {
            responseBytes += chunk.length;
            if (responseBytes > MAX_RESPONSE_BODY_BYTES) {
              finish(
                requestError(
                  502,
                  "API_RESPONSE_TOO_LARGE",
                  "API response exceeds the allowed size",
                ),
              );
              incomingResponse.destroy();
              request.destroy();
              return;
            }
            chunks.push(chunk);
          });
          incomingResponse.on("error", (error) => finish(error));
          incomingResponse.on("end", () =>
            finish(null, {
              statusCode: incomingResponse.statusCode,
              headers: incomingResponse.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      );
    } catch (error) {
      finish(error);
      return;
    }

    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      request.destroy();
      return;
    }
    request.on("error", (error) => finish(error));
    request.end(body === null ? undefined : body);
  });
}

function getResponseBody(response) {
  const contentType = response.headers["content-type"] || "";
  const text = response.body.toString("utf8");
  if (!text) {
    return null;
  }
  if (/application\/(?:[\w.-]+\+)?json\b/i.test(contentType)) {
    try {
      return JSON.parse(text);
    } catch {
      throw requestError(
        502,
        "API_INVALID_RESPONSE",
        "API returned an invalid response",
      );
    }
  }
  return text;
}

function validateResponse(response) {
  if (
    response === null ||
    typeof response !== "object" ||
    !Number.isInteger(response.statusCode) ||
    response.statusCode < 100 ||
    response.statusCode > 599 ||
    response.headers === null ||
    typeof response.headers !== "object" ||
    !Buffer.isBuffer(response.body)
  ) {
    throw requestError(
      502,
      "API_INVALID_RESPONSE",
      "API returned an invalid response",
    );
  }
  if (response.body.length > MAX_RESPONSE_BODY_BYTES) {
    throw requestError(
      502,
      "API_RESPONSE_TOO_LARGE",
      "API response exceeds the allowed size",
    );
  }
}

function sanitizeResponseHeaders(headers) {
  const sanitizedHeaders = Object.create(null);
  for (const [name, value] of Object.entries(headers)) {
    sanitizedHeaders[name] =
      name.toLowerCase() === "location" ? "[REDACTED]" : value;
  }
  return sanitizeExecutionValue(sanitizedHeaders);
}

function redirectRequest(response, currentUrl, method, headers, body) {
  const location = response.headers.location;
  if (typeof location !== "string" || !location) {
    return null;
  }

  let nextUrl;
  try {
    nextUrl = new URL(location, currentUrl);
  } catch {
    throw requestError(502, "API_INVALID_REDIRECT", "API redirect is invalid");
  }
  validateUrl(nextUrl);
  if (currentUrl.protocol === "https:" && nextUrl.protocol === "http:") {
    throw destinationBlocked();
  }

  let nextMethod = method;
  let nextBody = body;
  const nextHeaders = { ...headers };
  if (
    response.statusCode === 303 ||
    ([301, 302].includes(response.statusCode) && method === "POST")
  ) {
    nextMethod = "GET";
    nextBody = null;
    delete nextHeaders["content-type"];
  }

  if (currentUrl.origin !== nextUrl.origin) {
    for (const name of Object.keys(nextHeaders)) {
      if (!crossOriginRedirectHeaderAllowlist.has(name.toLowerCase())) {
        delete nextHeaders[name];
      }
    }
  }

  return { url: nextUrl, method: nextMethod, headers: nextHeaders, body: nextBody };
}

async function requestFollowingRedirects(
  request,
  resolveDestination,
  signal,
  url,
  method,
  headers,
  body,
  redirects = 0,
) {
  throwIfTimedOut(signal);
  const destination = await resolveDestination(url);
  throwIfTimedOut(signal);
  const response = await request({
    url,
    method,
    headers,
    body,
    destination,
    signal,
  });
  validateResponse(response);

  if (redirectStatuses.has(response.statusCode)) {
    const redirected = redirectRequest(response, url, method, headers, body);
    if (redirected) {
      if (redirects >= MAX_REDIRECTS) {
        throw requestError(502, "API_REDIRECT_LIMIT", "API redirect limit exceeded");
      }
      return requestFollowingRedirects(
        request,
        resolveDestination,
        signal,
        redirected.url,
        redirected.method,
        redirected.headers,
        redirected.body,
        redirects + 1,
      );
    }
  }

  if (response.statusCode >= 400) {
    throw requestError(502, "API_HTTP_ERROR", "API returned an error status");
  }
  return {
    status: response.statusCode,
    headers: sanitizeResponseHeaders(response.headers),
    body: getResponseBody(response),
  };
}

export function createApiRequestHandler({
  resolveDestination = resolvePublicDestination,
  request = sendPinnedRequest,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  return async function apiRequestHandler({
    node,
    context,
    signal: executionSignal,
  }) {
    const config = node.data?.config;
    const method =
      typeof config?.method === "string" ? config.method.toUpperCase() : "";
    if (!supportedMethods.has(method)) {
      throw invalidConfiguration();
    }

    const url = getRequestUrl(config.url, context);
    const headers = getHeaders(config.headers, context);
    const body = getRequestBody(config.body, headers, context);
    const controller = new AbortController();
    const abortFromExecution = () => controller.abort();
    if (executionSignal?.aborted) {
      controller.abort();
    } else {
      executionSignal?.addEventListener("abort", abortFromExecution, {
        once: true,
      });
    }
    let timeout;
    const timeoutPromise = new Promise((_, reject) => {
      timeout = setTimeout(() => {
        reject(requestError(504, "API_REQUEST_TIMEOUT", "API request timed out"));
        controller.abort();
      }, timeoutMs);
    });

    try {
      return await Promise.race([
        requestFollowingRedirects(
          request,
          resolveDestination,
          controller.signal,
          url,
          method,
          headers,
          body,
        ),
        timeoutPromise,
      ]);
    } catch (error) {
        if (safeApiErrorCodes.has(error?.code)) {
        throw error;
      }
      throw requestError(502, "API_REQUEST_FAILED", "API request failed");
    } finally {
      clearTimeout(timeout);
      executionSignal?.removeEventListener("abort", abortFromExecution);
    }
  };
}

export const apiRequestActionHandler = createApiRequestHandler();
