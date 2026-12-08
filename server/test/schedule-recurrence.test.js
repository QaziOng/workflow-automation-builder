import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calculateNextRun,
  zonedLocalToUtc,
} from "../src/services/schedule-recurrence.service.js";

test("resolves local times in UTC, New York, Kolkata, and Kathmandu", () => {
  const cases = [
    ["UTC", "2026-12-08T10:00:00.000Z"],
    ["America/New_York", "2026-12-08T15:00:00.000Z"],
    ["Asia/Kolkata", "2026-12-08T04:30:00.000Z"],
    ["Asia/Kathmandu", "2026-12-08T04:15:00.000Z"],
  ];

  for (const [timezone, expected] of cases) {
    assert.equal(
      zonedLocalToUtc(2026, 12, 8, 10, 0, timezone)?.toISOString(),
      expected,
    );
  }
});

test("calculates next daily runs for fractional-hour timezone offsets", () => {
  const cases = [
    ["Asia/Kolkata", "2026-12-07T04:30:00.000Z"],
    ["Asia/Kathmandu", "2026-12-07T04:15:00.000Z"],
  ];

  for (const [timezone, expected] of cases) {
    assert.equal(
      calculateNextRun(
        { type: "daily", time: "10:00", timezone },
        new Date("2026-12-07T00:00:00.000Z"),
      ).toISOString(),
      expected,
    );
  }
});

test("schedules intervals without a start time one interval after now", () => {
  const schedule = {
    type: "interval",
    intervalMinutes: 60,
    timezone: "UTC",
  };
  const now = new Date("2026-12-08T14:16:00.000Z");
  const firstRun = calculateNextRun(schedule, now);

  assert.equal(firstRun.toISOString(), "2026-12-08T15:16:00.000Z");
  assert.equal(
    calculateNextRun(schedule, firstRun).toISOString(),
    "2026-12-08T16:16:00.000Z",
  );
});

test("keeps DST gaps nonexistent and chooses the earlier ambiguous instant", () => {
  assert.equal(
    zonedLocalToUtc(2026, 3, 8, 2, 30, "America/New_York"),
    null,
  );
  assert.equal(
    calculateNextRun(
      { type: "daily", time: "02:30", timezone: "America/New_York" },
      new Date("2026-03-08T07:00:00.000Z"),
    ).toISOString(),
    "2026-03-09T06:30:00.000Z",
  );

  assert.equal(
    zonedLocalToUtc(2026, 11, 1, 1, 30, "America/New_York")?.toISOString(),
    "2026-11-01T05:30:00.000Z",
  );
  assert.equal(
    calculateNextRun(
      { type: "daily", time: "01:30", timezone: "America/New_York" },
      new Date("2026-10-31T12:00:00.000Z"),
    ).toISOString(),
    "2026-11-01T05:30:00.000Z",
  );
});

test("calculates weekly and monthly DST recurrences in the configured timezone", () => {
  assert.equal(
    calculateNextRun(
      {
        type: "weekly",
        weekdays: [0],
        time: "09:00",
        timezone: "America/New_York",
      },
      new Date("2026-03-06T12:00:00.000Z"),
    ).toISOString(),
    "2026-03-08T13:00:00.000Z",
  );
  assert.equal(
    calculateNextRun(
      {
        type: "monthly",
        dayOfMonth: 1,
        time: "09:00",
        timezone: "America/New_York",
      },
      new Date("2026-10-31T12:00:00.000Z"),
    ).toISOString(),
    "2026-11-01T14:00:00.000Z",
  );
});
