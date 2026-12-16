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
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
      index: true,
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
    claimedBy: { type: String, default: null },
    coordinationEpoch: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    coordinationState: {
      type: String,
      required: true,
      enum: ["idle", "fencing"],
      default: "idle",
    },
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
scheduledOccurrenceSchema.index(
  { status: 1, leaseExpiresAt: 1 },
  { name: "recover_expired_schedule_occurrences" },
);

const ScheduledOccurrence = mongoose.model(
  "ScheduledOccurrence",
  scheduledOccurrenceSchema,
);

export default ScheduledOccurrence;
