import mongoose from "mongoose";

const nodeLogSchema = new mongoose.Schema(
  {
    nodeId: { type: String, required: true },
    type: { type: String, required: true, enum: ["trigger", "action", "condition"] },
    status: {
      type: String,
      required: true,
      enum: ["success", "failed", "skipped"],
    },
    input: mongoose.Schema.Types.Mixed,
    output: mongoose.Schema.Types.Mixed,
    error: mongoose.Schema.Types.Mixed,
    startedAt: { type: Date, required: true },
    completedAt: { type: Date, required: true },
    durationMs: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const snapshotSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: 120 },
    nodes: { type: [mongoose.Schema.Types.Mixed], default: [] },
    edges: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const executionSchema = new mongoose.Schema(
  {
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workflow",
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
    triggerType: {
      type: String,
      required: true,
      enum: ["manual", "webhook", "schedule"],
    },
    status: {
      type: String,
      required: true,
      enum: ["Running", "Success", "Failed", "Uncertain"],
      default: "Running",
    },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Schedule",
      default: null,
    },
    occurrenceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ScheduledOccurrence",
      default: null,
    },
    scheduledFor: Date,
    scheduleTimezone: String,
    scheduleVersion: { type: Number, min: 1 },
    actionsStarted: { type: Boolean, default: false },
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
    dispatchReservationId: { type: String, default: null },
    lockOwnerToken: { type: String, default: null },
    lockGeneration: { type: Number, min: 0, default: null },
    input: { type: mongoose.Schema.Types.Mixed, default: {} },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: mongoose.Schema.Types.Mixed, default: null },
    nodeLogs: { type: [nodeLogSchema], default: [] },
    snapshot: { type: snapshotSchema, required: true },
    startedAt: { type: Date, required: true, default: Date.now },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, min: 0, default: null },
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

executionSchema.index(
  { ownerId: 1, startedAt: -1 },
  { name: "execution_history_by_owner" },
);
executionSchema.index(
  { workflowId: 1, startedAt: -1 },
  { name: "execution_history_by_workflow" },
);
executionSchema.index(
  { occurrenceId: 1 },
  {
    unique: true,
    partialFilterExpression: { occurrenceId: { $type: "objectId" } },
    name: "unique_schedule_occurrence_execution",
  },
);

const Execution = mongoose.model("Execution", executionSchema);

export default Execution;
