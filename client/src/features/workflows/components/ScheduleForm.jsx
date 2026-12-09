import { useMemo, useState } from "react";

import {
  buildSchedulePayload,
  createScheduleFormValues,
} from "../../../utils/schedule-form.js";
import {
  getDefaultTimezone,
  getTimezoneOptions,
  resolveLocalDateTime,
} from "../../../utils/schedule-timezone.js";

const timezoneOptions = getTimezoneOptions();
const weekdayOptions = [
  [0, "Sunday"],
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
];
const inputClass =
  "min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]";

export default function ScheduleForm({
  schedule = null,
  busy = false,
  error = "",
  onSave,
  onCancel,
}) {
  const isNewSchedule = !schedule || schedule._draftAction === "create";
  const [values, setValues] = useState(() =>
    createScheduleFormValues(schedule),
  );
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const wallClockResolution = useMemo(() => {
    if (values.type === "oneTime") {
      return resolveLocalDateTime(
        values.oneTimeDate,
        values.oneTimeTime,
        values.timezone,
      );
    }
    if (values.type === "interval" && values.startDate && values.startTime) {
      return resolveLocalDateTime(
        values.startDate,
        values.startTime,
        values.timezone,
      );
    }
    return null;
  }, [
    values.oneTimeDate,
    values.oneTimeTime,
    values.startDate,
    values.startTime,
    values.timezone,
    values.type,
  ]);
  const ambiguityNotice =
    wallClockResolution?.kind === "ambiguous"
      ? "This local time occurs twice; the earlier occurrence will be used."
      : "";

  function updateValue(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setFormError("");
    setNotice("");
  }

  async function submit(event) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    try {
      const { payload, notice: nextNotice } = buildSchedulePayload(
        values,
        isNewSchedule ? null : schedule,
      );
      setNotice(nextNotice);
      if (await onSave(payload)) {
        onCancel();
      }
    } catch (submitError) {
      setFormError(submitError.message || "Unable to validate this schedule.");
    }
  }

  return (
    <form className="grid gap-4" noValidate onSubmit={submit}>
      <label className="grid gap-1 text-xs font-medium text-[#525252]">
        <span>Name</span>
        <input
          className={inputClass}
          maxLength={120}
          onChange={(event) => updateValue("name", event.target.value)}
          required
          value={values.name}
        />
      </label>

      <label className="grid gap-1 text-xs font-medium text-[#525252]">
        <span>Recurrence</span>
        <select
          className={inputClass}
          onChange={(event) => updateValue("type", event.target.value)}
          value={values.type}
        >
          <option value="oneTime">One-time</option>
          <option value="interval">Interval</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
      </label>

      <label className="grid gap-1 text-xs font-medium text-[#525252]">
        <span>IANA timezone</span>
        {timezoneOptions ? (
          <select
            className={inputClass}
            onChange={(event) => updateValue("timezone", event.target.value)}
            value={values.timezone}
          >
            {!timezoneOptions.includes(values.timezone) && (
              <option value={values.timezone}>{values.timezone}</option>
            )}
            {timezoneOptions.map((timezone) => (
              <option key={timezone} value={timezone}>
                {timezone}
              </option>
            ))}
          </select>
        ) : (
          <>
            <input
              className={inputClass}
              list="schedule-timezone-options"
              onChange={(event) => updateValue("timezone", event.target.value)}
              value={values.timezone}
            />
            <datalist id="schedule-timezone-options">
              {[...new Set(["UTC", getDefaultTimezone()])].map((timezone) => (
                <option key={timezone} value={timezone} />
              ))}
            </datalist>
          </>
        )}
      </label>

      {values.type === "oneTime" && (
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-xs font-medium text-[#525252]">
            <span>Date</span>
            <input
              className={inputClass}
              onChange={(event) =>
                updateValue("oneTimeDate", event.target.value)
              }
              required
              type="date"
              value={values.oneTimeDate}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-[#525252]">
            <span>Time</span>
            <input
              className={inputClass}
              onChange={(event) =>
                updateValue("oneTimeTime", event.target.value)
              }
              required
              step="60"
              type="time"
              value={values.oneTimeTime}
            />
          </label>
        </div>
      )}

      {values.type === "interval" && (
        <>
          <label className="grid gap-1 text-xs font-medium text-[#525252]">
            <span>Interval (minutes)</span>
            <input
              className={inputClass}
              min="15"
              onChange={(event) =>
                updateValue("intervalMinutes", event.target.value)
              }
              required
              step="1"
              type="number"
              value={values.intervalMinutes}
            />
          </label>
          <fieldset className="grid grid-cols-2 gap-2 border-0 p-0">
            <legend className="mb-1 text-xs font-medium text-[#525252]">
              Optional start time
            </legend>
            <label className="grid gap-1 text-xs font-medium text-[#525252]">
              <span>Date</span>
              <input
                className={inputClass}
                onChange={(event) =>
                  updateValue("startDate", event.target.value)
                }
                type="date"
                value={values.startDate}
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-[#525252]">
              <span>Time</span>
              <input
                className={inputClass}
                onChange={(event) =>
                  updateValue("startTime", event.target.value)
                }
                step="60"
                type="time"
                value={values.startTime}
              />
            </label>
          </fieldset>
          <p className="m-0 text-xs leading-[1.5] text-[#737373]">
            Interval cadence uses elapsed time; the timezone interprets an
            optional start time.
          </p>
        </>
      )}

      {["daily", "weekly", "monthly"].includes(values.type) && (
        <label className="grid gap-1 text-xs font-medium text-[#525252]">
          <span>Time of day</span>
          <input
            className={inputClass}
            onChange={(event) => updateValue("time", event.target.value)}
            required
            step="60"
            type="time"
            value={values.time}
          />
        </label>
      )}

      {values.type === "weekly" && (
        <fieldset className="grid grid-cols-2 gap-2 rounded-lg border border-[#e5e5e7] p-2">
          <legend className="px-1 text-xs font-medium text-[#525252]">
            Repeat on
          </legend>
          {weekdayOptions.map(([weekday, label]) => (
            <label
              className="flex items-center gap-2 text-xs text-[#525252]"
              key={weekday}
            >
              <input
                checked={values.weekdays.includes(weekday)}
                onChange={(event) => {
                  const weekdays = event.target.checked
                    ? [...values.weekdays, weekday]
                    : values.weekdays.filter((value) => value !== weekday);
                  updateValue("weekdays", weekdays);
                }}
                type="checkbox"
                value={weekday}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}

      {values.type === "monthly" && (
        <>
          <label className="grid gap-1 text-xs font-medium text-[#525252]">
            <span>Day of month</span>
            <input
              className={inputClass}
              max="31"
              min="1"
              onChange={(event) =>
                updateValue("dayOfMonth", event.target.value)
              }
              required
              step="1"
              type="number"
              value={values.dayOfMonth}
            />
          </label>
          <p className="m-0 text-xs leading-[1.5] text-[#737373]">
            Months without this day are skipped.
          </p>
        </>
      )}

      {isNewSchedule && (
        <label className="flex items-center gap-2 text-xs font-medium text-[#525252]">
          <input
            className="cursor-pointer"
            checked={values.active}
            onChange={(event) => updateValue("active", event.target.checked)}
            type="checkbox"
          />
          <p className="cursor-pointer">Activate schedule immediately</p>
        </label>
      )}

      {(notice || ambiguityNotice) && (
        <p className="m-0 text-xs text-[#525252]" role="status">
          {notice || ambiguityNotice}
        </p>
      )}
      {(formError || error) && (
        <p className="m-0 text-xs text-[#b42332]" role="alert">
          {formError || error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <button
          className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="cursor-pointer min-h-9 rounded-lg border border-transparent bg-[#285dc4] px-3 text-xs font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          {busy ? "Applying…" : schedule ? "Apply changes" : "Add schedule"}
        </button>
      </div>
    </form>
  );
}
