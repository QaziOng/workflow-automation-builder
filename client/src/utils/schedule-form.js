import {
  formatWallClock,
  getDefaultTimezone,
  isValidIanaTimezone,
  resolveLocalDateTime,
} from "./schedule-timezone.js";

const scheduleTypes = new Set([
  "oneTime",
  "interval",
  "daily",
  "weekly",
  "monthly",
]);
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function createScheduleFormValues(schedule) {
  const timezone = schedule?.timezone || getDefaultTimezone();
  const oneTime = schedule?.oneTimeAt
    ? formatWallClock(schedule.oneTimeAt, timezone)
    : null;
  const startAt = schedule?.startAt
    ? formatWallClock(schedule.startAt, timezone)
    : null;

  return {
    name: schedule?.name || "Schedule",
    type: schedule?.type || "interval",
    timezone,
    active: schedule ? Boolean(schedule.active) : true,
    oneTimeDate: oneTime?.date || "",
    oneTimeTime: oneTime?.time || "",
    intervalMinutes: String(schedule?.intervalMinutes ?? 60),
    startDate: startAt?.date || "",
    startTime: startAt?.time || "",
    time: schedule?.time || "09:00",
    weekdays: Array.isArray(schedule?.weekdays) ? [...schedule.weekdays] : [],
    dayOfMonth: String(schedule?.dayOfMonth ?? 1),
  };
}

function resolveDateTime(date, time, timezone, label) {
  const result = resolveLocalDateTime(date, time, timezone);
  if (result.kind === "invalid-timezone") {
    throw new Error("Choose a valid IANA timezone.");
  }
  if (result.kind === "invalid-date-time") {
    throw new Error(`Enter a valid ${label} date and time.`);
  }
  if (result.kind === "nonexistent") {
    throw new Error(`${label} does not exist in this timezone because of a clock change.`);
  }
  return result;
}

export function buildSchedulePayload(values, schedule = null, now = new Date()) {
  const name = values.name.trim();
  const timezone = values.timezone.trim();
  if (!name || name.length > 120) {
    throw new Error("Schedule name must be between 1 and 120 characters.");
  }
  if (!isValidIanaTimezone(timezone)) {
    throw new Error("Choose a valid IANA timezone.");
  }
  if (!scheduleTypes.has(values.type)) {
    throw new Error("Choose a supported recurrence type.");
  }

  const payload = {
    name,
    type: values.type,
    timezone,
  };
  if (!schedule) {
    payload.active = Boolean(values.active);
  }
  let notice = "";

  if (values.type === "oneTime") {
    const result = resolveDateTime(
      values.oneTimeDate,
      values.oneTimeTime,
      timezone,
      "One-time schedule",
    );
    if (result.instant.getTime() <= new Date(now).getTime()) {
      throw new Error("One-time schedule must be in the future.");
    }
    payload.oneTimeAt = result.instant.toISOString();
    if (result.kind === "ambiguous") {
      notice =
        "This local time occurs twice; the earlier occurrence will be used.";
    }
  } else if (values.type === "interval") {
    const intervalMinutes = Number(values.intervalMinutes);
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 15) {
      throw new Error("Interval must be a whole number of at least 15 minutes.");
    }
    payload.intervalMinutes = intervalMinutes;

    const hasStartDate = Boolean(values.startDate);
    const hasStartTime = Boolean(values.startTime);
    if (hasStartDate !== hasStartTime) {
      throw new Error("Enter both a start date and start time, or leave both blank.");
    }
    if (!hasStartDate && schedule?.startAt) {
      throw new Error(
        "This schedule has a start time that cannot be cleared. Enter a replacement time.",
      );
    }
    if (hasStartDate) {
      const result = resolveDateTime(
        values.startDate,
        values.startTime,
        timezone,
        "Interval start",
      );
      payload.startAt = result.instant.toISOString();
      if (result.kind === "ambiguous") {
        notice =
          "This local time occurs twice; the earlier occurrence will be used.";
      }
    }
  } else {
    if (!timePattern.test(values.time)) {
      throw new Error("Time must use 24-hour HH:mm format.");
    }
    payload.time = values.time;

    if (values.type === "weekly") {
      const weekdays = [...new Set(values.weekdays.map(Number))].sort(
        (left, right) => left - right,
      );
      if (
        weekdays.length === 0 ||
        weekdays.some(
          (weekday) => !Number.isInteger(weekday) || weekday < 0 || weekday > 6,
        )
      ) {
        throw new Error("Select at least one valid weekday.");
      }
      payload.weekdays = weekdays;
    } else if (values.type === "monthly") {
      const dayOfMonth = Number(values.dayOfMonth);
      if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
        throw new Error("Day of month must be a whole number from 1 to 31.");
      }
      payload.dayOfMonth = dayOfMonth;
    }
  }

  return { payload, notice };
}
