const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function validateIanaTimezone(timezone) {
  if (typeof timezone !== "string" || timezone.length === 0) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

export function parseScheduleTime(value) {
  const match = timePattern.exec(value || "");
  if (!match) {
    throw new Error("Time must use 24-hour HH:mm format");
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function zonedFormatter(timezone) {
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

function zonedParts(date, timezone, formatter = zonedFormatter(timezone)) {
  const parts = formatter.formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return values;
}

export function zonedLocalToUtc(year, month, day, hour, minute, timezone) {
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  const formatter = zonedFormatter(timezone);
  const offsets = new Set();

  for (let hourOffset = -36; hourOffset <= 36; hourOffset += 6) {
    const instant = desiredUtc + hourOffset * 60 * 60 * 1000;
    const parts = zonedParts(new Date(instant), timezone, formatter);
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
    const parts = zonedParts(new Date(candidate), timezone, formatter);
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
    return null;
  }
  return new Date([...new Set(candidates)].sort((a, b) => a - b)[0]);
}

export function validateScheduleRecurrence(schedule) {
  if (!validateIanaTimezone(schedule.timezone)) {
    throw new Error("Timezone must be a valid IANA timezone");
  }

  switch (schedule.type) {
    case "oneTime": {
      const date = new Date(schedule.oneTimeAt);
      if (Number.isNaN(date.getTime())) {
        throw new Error("One-time schedule requires a valid date");
      }
      break;
    }
    case "interval":
      if (
        !Number.isInteger(schedule.intervalMinutes) ||
        schedule.intervalMinutes < 15
      ) {
        throw new Error("Interval must be an integer of at least 15 minutes");
      }
      if (
        schedule.startAt !== undefined &&
        Number.isNaN(new Date(schedule.startAt).getTime())
      ) {
        throw new Error("Interval start time must be valid");
      }
      break;
    case "daily":
      parseScheduleTime(schedule.time);
      break;
    case "weekly":
      parseScheduleTime(schedule.time);
      if (
        !Array.isArray(schedule.weekdays) ||
        schedule.weekdays.length === 0 ||
        schedule.weekdays.some(
          (weekday) =>
            !Number.isInteger(weekday) || weekday < 0 || weekday > 6,
        )
      ) {
        throw new Error("Weekly schedules require valid weekdays");
      }
      break;
    case "monthly":
      parseScheduleTime(schedule.time);
      if (
        !Number.isInteger(schedule.dayOfMonth) ||
        schedule.dayOfMonth < 1 ||
        schedule.dayOfMonth > 31
      ) {
        throw new Error("Monthly schedules require a day from 1 through 31");
      }
      break;
    default:
      throw new Error("Unsupported schedule type");
  }
}

function getLocalDateParts(date, timezone) {
  return zonedParts(date, timezone);
}

export function calculateNextRun(schedule, now = new Date()) {
  validateScheduleRecurrence(schedule);

  if (schedule.type === "oneTime") {
    const date = new Date(schedule.oneTimeAt);
    if (date.getTime() <= now.getTime()) {
      throw new Error("One-time schedule must be in the future");
    }
    return date;
  }

  if (schedule.type === "interval") {
    const intervalMs = schedule.intervalMinutes * 60 * 1000;
    if (!schedule.startAt) {
      return new Date(now.getTime() + intervalMs);
    }

    const startAt = new Date(schedule.startAt);
    if (Number.isNaN(startAt.getTime())) {
      throw new Error("Interval start time must be valid");
    }
    if (startAt.getTime() >= now.getTime()) {
      return startAt;
    }
    const elapsed = now.getTime() - startAt.getTime();
    const periods = Math.ceil(elapsed / intervalMs);
    return new Date(startAt.getTime() + periods * intervalMs);
  }

  const { hour, minute } = parseScheduleTime(schedule.time);
  const localNow = getLocalDateParts(now, schedule.timezone);

  if (schedule.type === "monthly") {
    for (let monthOffset = 0; monthOffset < 24; monthOffset += 1) {
      const monthIndex =
        localNow.year * 12 + (localNow.month - 1) + monthOffset;
      const year = Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (schedule.dayOfMonth > daysInMonth) {
        continue;
      }
      const candidate = zonedLocalToUtc(
        year,
        month,
        schedule.dayOfMonth,
        hour,
        minute,
        schedule.timezone,
      );
      if (candidate && candidate.getTime() > now.getTime()) {
        return candidate;
      }
    }
  } else {
    for (let dayOffset = 0; dayOffset < 366; dayOffset += 1) {
      const localDate = new Date(
        Date.UTC(localNow.year, localNow.month - 1, localNow.day + dayOffset),
      );
      const weekday = localDate.getUTCDay();
      if (
        schedule.type === "weekly" &&
        !schedule.weekdays.includes(weekday)
      ) {
        continue;
      }
      const candidate = zonedLocalToUtc(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth() + 1,
        localDate.getUTCDate(),
        hour,
        minute,
        schedule.timezone,
      );
      if (candidate && candidate.getTime() > now.getTime()) {
        return candidate;
      }
    }
  }

  throw new Error("Unable to calculate the next schedule occurrence");
}
