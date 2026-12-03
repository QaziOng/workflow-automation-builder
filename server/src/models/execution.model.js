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
    triggerType: {
      type: String,
      required: true,
      enum: ["manual", "webhook"],
    },
    status: {
      type: String,
      required: true,
      enum: ["Running", "Success", "Failed"],
      default: "Running",
    },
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

const Execution = mongoose.model("Execution", executionSchema);

export default Execution;
