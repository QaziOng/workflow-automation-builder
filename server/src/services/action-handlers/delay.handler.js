import { setTimeout as wait } from "node:timers/promises";
import { httpError } from "../../utils/http-error.js";

const MAX_DELAY_MS = 60_000;
const unitMilliseconds = {
  milliseconds: 1,
  seconds: 1000,
  minutes: 60_000,
};
const durationPattern = /^\d+(?:\.\d+)?$/;

function getDelayMilliseconds(config) {
  const multiplier = unitMilliseconds[config?.unit];
  const rawDuration = config?.duration;
  const duration =
    typeof rawDuration === "number"
      ? rawDuration
      : typeof rawDuration === "string" && durationPattern.test(rawDuration)
        ? Number(rawDuration)
        : NaN;
  const milliseconds = Math.round(duration * multiplier);

  if (
    !Number.isFinite(duration) ||
    !Number.isFinite(milliseconds) ||
    duration < 0 ||
    !multiplier ||
    milliseconds > MAX_DELAY_MS
  ) {
    throw httpError(
      400,
      "INVALID_DELAY_CONFIGURATION",
      "Delay configuration is invalid",
    );
  }

  return milliseconds;
}

export async function delayActionHandler({ node, signal }) {
  const delayedMs = getDelayMilliseconds(node.data?.config);
  await wait(delayedMs, undefined, { signal });
  return { delayedMs };
}
