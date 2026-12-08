import mongoose from "mongoose";

const workflowExecutionLockSchema = new mongoose.Schema(
  {
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workflow",
      required: true,
      unique: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    ownerToken: { type: String, default: null },
    generation: { type: Number, required: true, default: 0, min: 0 },
    expiresAt: Date,
    claimedAt: Date,
  },
  { timestamps: true },
);

workflowExecutionLockSchema.index(
  { ownerToken: 1, expiresAt: 1 },
  { name: "workflow_lock_recovery" },
);

const WorkflowExecutionLock = mongoose.model(
  "WorkflowExecutionLock",
  workflowExecutionLockSchema,
);

export default WorkflowExecutionLock;
