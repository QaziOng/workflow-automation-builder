export function isValidIanaTimezone(timezone) {
  if (typeof timezone !== "string" || timezone.trim() === "") {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

export function getDefaultTimezone() {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidIanaTimezone(timezone) ? timezone : "UTC";
  } catch {
    return "UTC";
  }
}

export function getTimezoneOptions() {
  if (typeof Intl.supportedValuesOf !== "function") {
    return null;
  }
  try {
    return [
      ...new Set([
        "UTC",
        getDefaultTimezone(),
        ...Intl.supportedValuesOf("timeZone"),
      ]),
    ].sort();
  } catch {
    return null;
  }
}

function createFormatter(timezone) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

function getZonedParts(date, formatter) {
  return Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)]),
  );
}

export function resolveLocalDateTime(dateValue, timeValue, timezone) {
  if (!isValidIanaTimezone(timezone)) {
    return { kind: "invalid-timezone" };
  }
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue || "");
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeValue || "");
  if (!dateMatch || !timeMatch) {
    return { kind: "invalid-date-time" };
  }

  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText] = timeMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const localDate = new Date(0);
  localDate.setUTCFullYear(year, month - 1, day);
  localDate.setUTCHours(hour, minute, 0, 0);
  if (
    localDate.getUTCFullYear() !== year ||
    localDate.getUTCMonth() !== month - 1 ||
    localDate.getUTCDate() !== day
  ) {
    return { kind: "invalid-date-time" };
  }

  const desiredUtc = localDate.getTime();
  const formatter = createFormatter(timezone);
  const offsets = new Set();
  for (let hourOffset = -36; hourOffset <= 36; hourOffset += 6) {
    const instant = desiredUtc + hourOffset * 60 * 60 * 1000;
    const parts = getZonedParts(new Date(instant), formatter);
    offsets.add(
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ) - instant,
    );
  }

  const candidates = [];
  for (const offset of offsets) {
    const candidate = desiredUtc - offset;
    const parts = getZonedParts(new Date(candidate), formatter);
    if (
      parts.year === year &&
      parts.month === month &&
      parts.day === day &&
      parts.hour === hour &&
      parts.minute === minute &&
      parts.second === 0
    ) {
      candidates.push(candidate);
    }
  }

  if (candidates.length === 0) {
    return { kind: "nonexistent" };
  }
  candidates.sort((left, right) => left - right);
  return {
    kind: candidates.length > 1 ? "ambiguous" : "resolved",
    instant: new Date(candidates[0]),
  };
}

export function formatWallClock(instantValue, timezone) {
  const instant = new Date(instantValue);
  if (!isValidIanaTimezone(timezone) || Number.isNaN(instant.getTime())) {
    return null;
  }

  const parts = getZonedParts(instant, createFormatter(timezone));
  return {
    date: [
      String(parts.year).padStart(4, "0"),
      String(parts.month).padStart(2, "0"),
      String(parts.day).padStart(2, "0"),
    ].join("-"),
    time: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`,
  };
}

export function formatInstantInTimezone(instantValue, timezone) {
  const instant = new Date(instantValue);
  if (!isValidIanaTimezone(timezone) || Number.isNaN(instant.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(instant);
}
