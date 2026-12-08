import { formatInstantInTimezone } from "./schedule-timezone.js";

const statuses = new Set(["active", "paused", "completed", "cancelled"]);
const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getScheduleStatus(schedule) {
  if (statuses.has(schedule?.status)) {
    return schedule.status;
  }
  if (typeof schedule?.active === "boolean") {
    return schedule.active ? "active" : "paused";
  }
  return "unknown";
}

export function getScheduleActions(schedule) {
  const status = getScheduleStatus(schedule);
  const mutable = status === "active" || status === "paused";
  return {
    canEdit: mutable,
    canPause: status === "active",
    canResume: status === "paused",
    canCancel: mutable,
    canDelete: status === "completed" || status === "cancelled",
  };
}

export function scheduleStatusLabel(status) {
  return (
    {
      active: "Active",
      paused: "Paused",
      completed: "Completed",
      cancelled: "Cancelled",
    }[status] || "Unknown"
  );
}

export function scheduleTypeLabel(type) {
  return (
    {
      oneTime: "One-time",
      interval: "Interval",
      daily: "Daily",
      weekly: "Weekly",
      monthly: "Monthly",
    }[type] || "Schedule"
  );
}

export function scheduleRecurrenceSummary(schedule) {
  const timezone = schedule.timezone || "UTC";
  if (schedule.type === "oneTime") {
    const time = formatScheduleTimestamp(schedule.oneTimeAt, timezone);
    return time ? `Once at ${time}` : "One-time schedule";
  }
  if (schedule.type === "interval") {
    const start = schedule.startAt
      ? formatScheduleTimestamp(schedule.startAt, timezone)
      : null;
    return `Every ${schedule.intervalMinutes} minutes${start ? ` from ${start}` : ""}`;
  }
  if (schedule.type === "daily") {
    return `Daily at ${schedule.time}`;
  }
  if (schedule.type === "weekly") {
    const weekdays = (schedule.weekdays || [])
      .map((weekday) => weekdayNames[weekday])
      .filter(Boolean)
      .join(", ");
    return `Weekly${weekdays ? ` on ${weekdays}` : ""} at ${schedule.time}`;
  }
  if (schedule.type === "monthly") {
    return `Monthly on day ${schedule.dayOfMonth} at ${schedule.time} (months without that day are skipped)`;
  }
  return "Recurrence details unavailable";
}

export function formatScheduleTimestamp(value, timezone) {
  if (!value) {
    return null;
  }
  return formatInstantInTimezone(value, timezone) || "Unavailable";
}

export function scheduleNextRunSummary(schedule) {
  const status = getScheduleStatus(schedule);
  if (status === "paused") {
    return "Not scheduled while paused";
  }
  if (status !== "active" || !schedule.nextRunAt) {
    return "No upcoming execution";
  }
  return (
    formatScheduleTimestamp(
      schedule.nextRunAt,
      schedule.timezone || "UTC",
    ) || "Unavailable"
  );
}
