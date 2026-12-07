import mongoose from "mongoose";
import {
  calculateNextRun,
  validateScheduleRecurrence,
} from "../services/schedule-recurrence.service.js";

const scheduleSchema = new mongoose.Schema(
  {
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workflow",
      required: true,
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "Schedule",
    },
    active: {
      type: Boolean,
      required: true,
      default: false,
    },
    type: {
      type: String,
      required: true,
      enum: ["oneTime", "interval", "daily", "weekly", "monthly"],
    },
    timezone: {
      type: String,
      required: true,
      default: "UTC",
    },
    oneTimeAt: Date,
    intervalMinutes: {
      type: Number,
      min: 15,
    },
    startAt: Date,
    time: {
      type: String,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    weekdays: [
      {
        type: Number,
        min: 0,
        max: 6,
      },
    ],
    dayOfMonth: {
      type: Number,
      min: 1,
      max: 31,
    },
    nextRunAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_document, result) {
        delete result.__v;
        return result;
      },
    },
  },
);

scheduleSchema.index(
  { workflowId: 1, createdAt: -1 },
  { name: "schedule_history_by_workflow" },
);
scheduleSchema.index(
  { ownerId: 1, workflowId: 1, createdAt: -1 },
  { name: "schedule_history_by_owner_workflow" },
);
scheduleSchema.index(
  { active: 1, nextRunAt: 1 },
  { name: "active_schedule_due_runs" },
);

scheduleSchema.pre("validate", function validateRecurrenceFields() {
  try {
    validateScheduleRecurrence(this);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Invalid schedule";
    const path =
      this.type === "interval"
        ? "intervalMinutes"
        : this.type === "weekly"
          ? "weekdays"
          : this.type === "monthly"
            ? "dayOfMonth"
            : this.type === "daily"
              ? "time"
              : "timezone";
    this.invalidate(path, message);
  }

  if (this.nextRunAt) {
    return;
  }
  try {
    this.nextRunAt = calculateNextRun(this);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Invalid schedule";
    this.invalidate("nextRunAt", message);
  }
});

scheduleSchema.pre("findOneAndUpdate", async function validateRecurrenceUpdate() {
  await validateQueryRecurrenceUpdate(this, false);
});

scheduleSchema.pre("updateOne", async function validateOneRecurrenceUpdate() {
  await validateQueryRecurrenceUpdate(this, false);
});

scheduleSchema.pre("updateMany", async function validateManyRecurrenceUpdate() {
  await validateQueryRecurrenceUpdate(this, true);
});

const recurrenceFields = [
  "type",
  "timezone",
  "oneTimeAt",
  "intervalMinutes",
  "startAt",
  "time",
  "weekdays",
  "dayOfMonth",
];

function getRecurrenceUpdate(update) {
  if (Array.isArray(update)) {
    return null;
  }

  const set = {};
  if (update?.$set && typeof update.$set === "object") {
    Object.assign(set, update.$set);
  }
  for (const [key, value] of Object.entries(update || {})) {
    if (!key.startsWith("$")) {
      set[key] = value;
    }
  }

  const unset = update?.$unset && typeof update.$unset === "object"
    ? Object.keys(update.$unset)
    : [];
  return { set, unset };
}

async function validateQueryRecurrenceUpdate(query, multiple) {
  const update = query.getUpdate();
  if (Array.isArray(update)) {
    return;
  }

  const parts = getRecurrenceUpdate(update);
  if (!parts) {
    return;
  }
  const recurrenceChanged =
    recurrenceFields.some((field) => Object.hasOwn(parts.set, field)) ||
    recurrenceFields.some((field) => parts.unset.includes(field));
  if (!recurrenceChanged) {
    return;
  }

  const currents = multiple
    ? await query.model.find(query.getQuery()).lean()
    : await query.model.find(query.getQuery()).limit(1).lean();

  for (const current of currents) {
    const candidate = { ...current, ...parts.set };
    for (const field of parts.unset) {
      delete candidate[field];
    }
    try {
      validateScheduleRecurrence(candidate);
      const nextRunAt = calculateNextRun(candidate);
      if (multiple) {
        throw new Error(
          "updateMany cannot safely recalculate per-document recurrence nextRunAt; use updateOne",
        );
      }
      if (update?.$set) {
        update.$set.nextRunAt = nextRunAt;
      } else {
        update.$set = { nextRunAt };
      }
    } catch (error) {
      throw error instanceof Error
        ? new Error(`Invalid schedule: ${error.message}`)
        : new Error("Invalid schedule");
    }
  }
}

const Schedule = mongoose.model("Schedule", scheduleSchema);

export default Schedule;
