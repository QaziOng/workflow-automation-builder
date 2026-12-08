import { MAX_EXECUTION_DURATION_MS } from "./execution.config.js";

function positiveInteger(name, fallback) {
  const configured = process.env[name];
  if (configured === undefined) {
    return fallback;
  }
  const value = Number(configured);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

export const SCHEDULER_POLL_INTERVAL_MS = positiveInteger(
  "SCHEDULER_POLL_INTERVAL_MS",
  1000,
);
if (SCHEDULER_POLL_INTERVAL_MS > 3_600_000) {
  throw new Error("SCHEDULER_POLL_INTERVAL_MS must not exceed 3600000");
}
export const SCHEDULER_LEASE_MS = positiveInteger(
  "SCHEDULER_LEASE_MS",
  30000,
);
export const SCHEDULER_RENEW_INTERVAL_MS = positiveInteger(
  "SCHEDULER_RENEW_INTERVAL_MS",
  5000,
);
if (SCHEDULER_RENEW_INTERVAL_MS >= SCHEDULER_LEASE_MS) {
  throw new Error(
    "SCHEDULER_RENEW_INTERVAL_MS must be strictly shorter than SCHEDULER_LEASE_MS",
  );
}
export const SCHEDULER_BATCH_SIZE = positiveInteger(
  "SCHEDULER_BATCH_SIZE",
  20,
);
if (SCHEDULER_BATCH_SIZE > 1000) {
  throw new Error("SCHEDULER_BATCH_SIZE must not exceed 1000");
}
export const SCHEDULER_SHUTDOWN_GRACE_MS = positiveInteger(
  "SCHEDULER_SHUTDOWN_GRACE_MS",
  30000,
);
if (SCHEDULER_SHUTDOWN_GRACE_MS > 86_400_000) {
  throw new Error("SCHEDULER_SHUTDOWN_GRACE_MS must not exceed 86400000");
}
if (SCHEDULER_SHUTDOWN_GRACE_MS < MAX_EXECUTION_DURATION_MS) {
  throw new Error(
    "SCHEDULER_SHUTDOWN_GRACE_MS must be at least WORKFLOW_EXECUTION_TIMEOUT_MS",
  );
}

export function validateSchedulerConfiguration({
  leaseMs,
  renewalMs,
  pollMs,
  batchSize,
  executionTimeoutMs,
  shutdownGraceMs,
}) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0) {
    throw new Error("SCHEDULER_LEASE_MS must be a positive integer");
  }
  if (!Number.isSafeInteger(renewalMs) || renewalMs <= 0) {
    throw new Error("SCHEDULER_RENEW_INTERVAL_MS must be a positive integer");
  }
  if (renewalMs >= leaseMs) {
    throw new Error(
      "SCHEDULER_RENEW_INTERVAL_MS must be strictly shorter than SCHEDULER_LEASE_MS",
    );
  }
  if (!Number.isSafeInteger(pollMs) || pollMs <= 0 || pollMs > 3_600_000) {
    throw new Error("SCHEDULER_POLL_INTERVAL_MS must be between 1 and 3600000");
  }
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0 || batchSize > 1000) {
    throw new Error("SCHEDULER_BATCH_SIZE must be between 1 and 1000");
  }
  if (
    !Number.isSafeInteger(shutdownGraceMs) ||
    shutdownGraceMs < executionTimeoutMs
  ) {
    throw new Error(
      "SCHEDULER_SHUTDOWN_GRACE_MS must be at least WORKFLOW_EXECUTION_TIMEOUT_MS",
    );
  }
}

validateSchedulerConfiguration({
  leaseMs: SCHEDULER_LEASE_MS,
  renewalMs: SCHEDULER_RENEW_INTERVAL_MS,
  pollMs: SCHEDULER_POLL_INTERVAL_MS,
  batchSize: SCHEDULER_BATCH_SIZE,
  executionTimeoutMs: MAX_EXECUTION_DURATION_MS,
  shutdownGraceMs: SCHEDULER_SHUTDOWN_GRACE_MS,
});
