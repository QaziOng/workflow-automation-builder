import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatScheduleTimestamp,
  getScheduleActions,
  getScheduleStatus,
  scheduleNextRunSummary,
  scheduleRecurrenceSummary,
  scheduleStatusLabel,
} from "../src/utils/schedule-display.js";

test("uses backend schedule status over legacy active flags", () => {
  assert.equal(getScheduleStatus({ status: "completed", active: true }), "completed");
  assert.equal(getScheduleStatus({ active: false }), "paused");
  assert.equal(getScheduleStatus({}), "unknown");
  assert.equal(scheduleStatusLabel("cancelled"), "Cancelled");
});

test("offers lifecycle actions only for mutable schedule states", () => {
  assert.deepEqual(getScheduleActions({ status: "active" }), {
    canEdit: true,
    canPause: true,
    canResume: false,
    canCancel: true,
    canDelete: false,
  });
  assert.deepEqual(getScheduleActions({ status: "paused" }), {
    canEdit: true,
    canPause: false,
    canResume: true,
    canCancel: true,
    canDelete: false,
  });
  for (const status of ["completed", "cancelled", "unknown"]) {
    assert.deepEqual(getScheduleActions({ status }), {
      canEdit: false,
      canPause: false,
      canResume: false,
      canCancel: false,
      canDelete: status !== "unknown",
    });
  }
});

test("formats recurrence and next execution in the configured timezone", () => {
  const schedule = {
    status: "active",
    type: "weekly",
    weekdays: [0, 3],
    time: "09:15",
    timezone: "Asia/Kolkata",
    nextRunAt: "2026-12-08T04:30:00.000Z",
  };

  assert.equal(scheduleRecurrenceSummary(schedule), "Weekly on Sun, Wed at 09:15");
  assert.match(scheduleNextRunSummary(schedule), /10:00/);
  assert.equal(
    formatScheduleTimestamp("invalid", "UTC"),
    "Unavailable",
  );
  assert.equal(
    scheduleNextRunSummary({ nextRunAt: null }),
    "No upcoming execution",
  );
  assert.equal(
    scheduleNextRunSummary({
      status: "paused",
      nextRunAt: "2026-12-08T04:30:00.000Z",
    }),
    "Not scheduled while paused",
  );
  assert.equal(
    scheduleNextRunSummary({
      status: "completed",
      nextRunAt: "2026-12-08T04:30:00.000Z",
    }),
    "No upcoming execution",
  );
});

test("summarizes each recurrence type without deriving schedule state", () => {
  assert.match(
    scheduleRecurrenceSummary({
      type: "oneTime",
      timezone: "UTC",
      oneTimeAt: "2026-12-08T10:00:00.000Z",
    }),
    /Once at .*10:00/,
  );
  assert.match(
    scheduleRecurrenceSummary({
      type: "interval",
      intervalMinutes: 45,
      timezone: "UTC",
      startAt: "2026-12-08T10:00:00.000Z",
    }),
    /Every 45 minutes from .*10:00/,
  );
  assert.equal(
    scheduleRecurrenceSummary({ type: "daily", time: "09:30" }),
    "Daily at 09:30",
  );
  assert.equal(
    scheduleRecurrenceSummary({
      type: "monthly",
      dayOfMonth: 31,
      time: "09:30",
    }),
    "Monthly on day 31 at 09:30 (months without that day are skipped)",
  );
});
