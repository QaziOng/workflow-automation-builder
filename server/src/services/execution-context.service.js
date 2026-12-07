const unsafePathSegments = new Set(["__proto__", "prototype", "constructor"]);
const supportedTriggerTypes = new Set(["manual", "webhook", "schedule"]);
const dynamicPathPattern = /\{\{\s*([^{}]+?)\s*\}\}/g;
const exactDynamicPathPattern = /^\{\{\s*([^{}]+?)\s*\}\}$/;

export function createExecutionContext(triggerType, payload = {}) {
  if (!supportedTriggerTypes.has(triggerType)) {
    throw new TypeError("Execution trigger type must be manual, webhook, or schedule");
  }

  return {
    trigger: {
      type: triggerType,
      payload,
    },
    nodes: {},
  };
}

export function resolveFieldPath(context, path) {
  if (typeof path !== "string" || path.length === 0) {
    return undefined;
  }

  const segments = path.split(".");
  if (
    segments.some(
      (segment) =>
        segment.length === 0 || unsafePathSegments.has(segment),
    )
  ) {
    return undefined;
  }

  let value = context;
  for (const segment of segments) {
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, segment)
    ) {
      return undefined;
    }
    value = value[segment];
  }

  return value;
}

export function resolveDynamicValue(value, context) {
  if (typeof value === "string") {
    const exactMatch = value.match(exactDynamicPathPattern);
    if (exactMatch) {
      return resolveRequiredPath(context, exactMatch[1]);
    }

    return value.replace(dynamicPathPattern, (_match, path) =>
      stringifyTemplateValue(resolveRequiredPath(context, path)),
    );
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveDynamicValue(item, context));
  }

  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        resolveDynamicValue(child, context),
      ]),
    );
  }

  return value;
}

function resolveRequiredPath(context, path) {
  const value = resolveFieldPath(context, path.trim());
  if (value === undefined) {
    throw new TypeError("Dynamic field path could not be resolved");
  }
  return value;
}

function stringifyTemplateValue(value) {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || typeof value !== "object") {
    return String(value);
  }
  return JSON.stringify(value);
}
