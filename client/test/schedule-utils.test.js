import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildSchedulePayload,
  createScheduleFormValues,
} from "../src/utils/schedule-form.js";
import {
  formatInstantInTimezone,
  formatWallClock,
  resolveLocalDateTime,
} from "../src/utils/schedule-timezone.js";
import { createSchedule } from "../src/services/workflowService.js";

const now = new Date("2026-12-01T00:00:00.000Z");
const common = {
  name: "  Payroll  ",
  timezone: "UTC",
  active: true,
  type: "daily",
  time: "09:30",
  weekdays: [],
  dayOfMonth: "1",
  intervalMinutes: "60",
  oneTimeDate: "2026-12-08",
  oneTimeTime: "10:00",
  startDate: "",
  startTime: "",
};

test("builds type-specific payloads without unrelated recurrence fields", () => {
  assert.deepEqual(buildSchedulePayload(common, null, now).payload, {
    name: "Payroll",
    type: "daily",
    timezone: "UTC",
    active: true,
    time: "09:30",
  });

  assert.deepEqual(
    buildSchedulePayload(
      {
        ...common,
        type: "oneTime",
        timezone: "Asia/Kolkata",
      },
      null,
      now,
    ).payload,
    {
      name: "Payroll",
      type: "oneTime",
      timezone: "Asia/Kolkata",
      active: true,
      oneTimeAt: "2026-12-08T04:30:00.000Z",
    },
  );

  assert.deepEqual(
    buildSchedulePayload(
      {
        ...common,
        type: "interval",
        intervalMinutes: "75",
        startDate: "2026-12-08",
        startTime: "10:00",
        timezone: "Asia/Kathmandu",
      },
      null,
      now,
    ).payload,
    {
      name: "Payroll",
      type: "interval",
      timezone: "Asia/Kathmandu",
      active: true,
      intervalMinutes: 75,
      startAt: "2026-12-08T04:15:00.000Z",
    },
  );

  assert.deepEqual(
    buildSchedulePayload(
      { ...common, type: "weekly", weekdays: [5, 0, 2, 2] },
      null,
      now,
    ).payload,
    {
      name: "Payroll",
      type: "weekly",
      timezone: "UTC",
      active: true,
      time: "09:30",
      weekdays: [0, 2, 5],
    },
  );

  assert.deepEqual(
    buildSchedulePayload(
      { ...common, type: "monthly", dayOfMonth: "31" },
      null,
      now,
    ).payload,
    {
      name: "Payroll",
      type: "monthly",
      timezone: "UTC",
      active: true,
      time: "09:30",
      dayOfMonth: 31,
    },
  );
});

test("resolves fractional-offset, ambiguous, and nonexistent local times", () => {
  assert.equal(
    resolveLocalDateTime("2026-12-08", "10:00", "Asia/Kolkata")
      .instant.toISOString(),
    "2026-12-08T04:30:00.000Z",
  );
  assert.equal(
    resolveLocalDateTime("2026-12-08", "10:00", "Asia/Kathmandu")
      .instant.toISOString(),
    "2026-12-08T04:15:00.000Z",
  );
  assert.equal(
    resolveLocalDateTime("2026-11-01", "01:30", "America/New_York")
      .instant.toISOString(),
    "2026-11-01T05:30:00.000Z",
  );
  assert.equal(
    resolveLocalDateTime("2026-11-01", "01:30", "America/New_York").kind,
    "ambiguous",
  );
  assert.equal(
    resolveLocalDateTime("2026-03-08", "02:30", "America/New_York").kind,
    "nonexistent",
  );
  assert.equal(
    resolveLocalDateTime("2026-02-30", "10:00", "UTC").kind,
    "invalid-date-time",
  );
  assert.equal(
    resolveLocalDateTime("2026-12-08", "10:00", "Invalid/Zone").kind,
    "invalid-timezone",
  );
});

test("prepopulates existing values in their configured timezone", () => {
  const values = createScheduleFormValues({
    name: "Monthly report",
    type: "oneTime",
    timezone: "Asia/Kolkata",
    oneTimeAt: "2026-12-08T04:30:00.000Z",
  });

  assert.equal(values.oneTimeDate, "2026-12-08");
  assert.equal(values.oneTimeTime, "10:00");
  assert.equal(
    formatWallClock("2026-12-08T04:30:00.000Z", "Asia/Kolkata").time,
    "10:00",
  );
  assert.match(
    formatInstantInTimezone("2026-12-08T04:30:00.000Z", "Asia/Kolkata"),
    /10:00/,
  );
});

test("editing omits stale recurrence fields and does not offer startAt clearing", () => {
  const existing = {
    _id: "schedule-1",
    type: "interval",
    timezone: "UTC",
    startAt: "2026-12-08T10:00:00.000Z",
  };
  const values = {
    ...common,
    type: "weekly",
    weekdays: [1],
    startDate: "",
    startTime: "",
  };
  const result = buildSchedulePayload(values, existing, now).payload;
  assert.deepEqual(result, {
    name: "Payroll",
    type: "weekly",
    timezone: "UTC",
    time: "09:30",
    weekdays: [1],
  });
  assert.equal(Object.hasOwn(result, "startAt"), false);
  assert.equal(Object.hasOwn(result, "intervalMinutes"), false);

  assert.throws(
    () =>
      buildSchedulePayload(
        { ...common, type: "interval" },
        existing,
        now,
      ),
    /cannot be cleared/,
  );
});

test("validates interval, weekly, monthly, and future one-time values", () => {
  assert.throws(
    () =>
      buildSchedulePayload(
        { ...common, type: "interval", intervalMinutes: "14" },
        null,
        now,
      ),
    /at least 15 minutes/,
  );
  assert.throws(
    () =>
      buildSchedulePayload(
        { ...common, type: "weekly", weekdays: [] },
        null,
        now,
      ),
    /at least one valid weekday/,
  );
  assert.throws(
    () =>
      buildSchedulePayload(
        { ...common, type: "monthly", dayOfMonth: "32" },
        null,
        now,
      ),
    /from 1 to 31/,
  );
  assert.throws(
    () =>
      buildSchedulePayload(
        {
          ...common,
          type: "oneTime",
          oneTimeDate: "2026-12-01",
          oneTimeTime: "00:00",
        },
        null,
        now,
      ),
    /must be in the future/,
  );
});

test("preserves API validation errors for schedule form feedback", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: "INVALID_SCHEDULE",
          message: "Timezone must be a valid IANA timezone",
        },
      }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );

  try {
    await assert.rejects(
      createSchedule("workflow-1", {
        type: "daily",
        timezone: "Invalid/Zone",
        time: "09:00",
      }),
      (error) =>
        error.name === "ApiError" &&
        error.code === "INVALID_SCHEDULE" &&
        error.message === "Timezone must be a valid IANA timezone",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
