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
  5000,
);
if (SCHEDULER_SHUTDOWN_GRACE_MS > 86_400_000) {
  throw new Error("SCHEDULER_SHUTDOWN_GRACE_MS must not exceed 86400000");
}
