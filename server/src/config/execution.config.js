const configuredDuration = process.env.WORKFLOW_EXECUTION_TIMEOUT_MS;

export const MAX_EXECUTION_DURATION_MS =
  configuredDuration === undefined ? 30_000 : Number(configuredDuration);

if (
  !Number.isSafeInteger(MAX_EXECUTION_DURATION_MS) ||
  MAX_EXECUTION_DURATION_MS <= 0 ||
  MAX_EXECUTION_DURATION_MS > 2_147_483_647
) {
  throw new Error(
    "WORKFLOW_EXECUTION_TIMEOUT_MS must be a positive integer no greater than 2147483647",
  );
}
