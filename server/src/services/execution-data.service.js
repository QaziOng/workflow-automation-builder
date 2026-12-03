const MAX_STORED_VALUE_BYTES = 64 * 1024;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_EXECUTION_DOCUMENT_BYTES = 8 * 1024 * 1024;
const MAX_EXECUTION_REACHABLE_NODES = 1000;
const EXECUTION_TERMINAL_RESERVE_BYTES = 1024 * 1024;
const MAX_VALUE_DEPTH = 20;
const sensitiveKeyPattern =
  /password|token|authorization|authenticate|cookie|session|credentials?|secret|signature|private[_-]?key|access[_-]?key|api[_-]?key/i;
const unsafeKeyPattern = /^(?:__proto__|prototype|constructor)$/;

function redact(value, ancestors, depth) {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }

  if (depth >= MAX_VALUE_DEPTH) {
    return "[Omitted: maximum nesting depth exceeded]";
  }

  if (typeof value !== "object") {
    return "[Omitted: unsupported value]";
  }

  if (ancestors.has(value)) {
    return "[Omitted: circular reference]";
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  ancestors.add(value);
  let result;

  if (Array.isArray(value)) {
    result = value.map((item) => redact(item, ancestors, depth + 1));
  } else {
    result = {};
    for (const [key, child] of Object.entries(value)) {
      if (unsafeKeyPattern.test(key)) {
        continue;
      }
      result[key] =
        key.toLowerCase() === "headers" &&
        child !== null &&
        typeof child === "object" &&
        !Array.isArray(child)
          ? redactHeaderValues(child)
          : sensitiveKeyPattern.test(key)
        ? "[REDACTED]"
        : redact(child, ancestors, depth + 1);
    }
  }

  ancestors.delete(value);
  return result;
}

function redactHeaderValues(headers) {
  const result = {};
  for (const name of Object.keys(headers)) {
    if (!unsafeKeyPattern.test(name)) {
      result[name] = "[REDACTED]";
    }
  }
  return result;
}

export function sanitizeExecutionValue(
  value,
  maxBytes = MAX_STORED_VALUE_BYTES,
) {
  const sanitized = redact(value, new WeakSet(), 0);
  const serialized = JSON.stringify(sanitized);

  if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
    return `[Omitted: exceeds ${maxBytes}-byte storage limit]`;
  }

  return sanitized;
}

export function getExecutionDocumentSize(execution) {
  return Buffer.byteLength(JSON.stringify(execution), "utf8");
}

export {
  EXECUTION_TERMINAL_RESERVE_BYTES,
  MAX_EXECUTION_DOCUMENT_BYTES,
  MAX_EXECUTION_REACHABLE_NODES,
  MAX_SNAPSHOT_BYTES,
};
