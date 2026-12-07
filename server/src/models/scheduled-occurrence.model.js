import mongoose from "mongoose";

const scheduledOccurrenceSchema = new mongoose.Schema(
  {
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Schedule",
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workflow",
      required: true,
    },
    intendedAt: { type: Date, required: true },
    uniqueKey: { type: String, required: true },
    scheduleVersion: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      required: true,
      enum: ["pending", "claimed", "running", "completed", "failed", "uncertain", "skipped"],
    },
    executionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Execution",
      default: null,
    },
    claimToken: { type: String, default: null },
    leaseExpiresAt: Date,
  },
  { timestamps: true },
);

scheduledOccurrenceSchema.index(
  { scheduleId: 1, intendedAt: 1 },
  { unique: true, name: "stable_schedule_occurrence" },
);
scheduledOccurrenceSchema.index(
  { uniqueKey: 1 },
  { unique: true, name: "stable_schedule_occurrence_key" },
);

const ScheduledOccurrence = mongoose.model(
  "ScheduledOccurrence",
  scheduledOccurrenceSchema,
);

export default ScheduledOccurrence;
