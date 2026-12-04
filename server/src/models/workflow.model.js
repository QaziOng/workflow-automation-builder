import mongoose from "mongoose";

const workflowSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: "",
      maxlength: 2000,
    },
    active: {
      type: Boolean,
      default: false,
    },
    webhookTokenHash: {
      type: String,
      select: false,
    },
    nodes: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    edges: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_document, result) {
        delete result.webhookTokenHash;
        return result;
      },
    },
  },
);

workflowSchema.virtual("hasWebhookCredential").get(function hasWebhookCredential() {
  return Boolean(this.webhookTokenHash);
});

workflowSchema.index(
  { webhookTokenHash: 1 },
  { name: "unique_webhook_token_hash", unique: true, sparse: true },
);

const Workflow = mongoose.model("Workflow", workflowSchema);

export default Workflow;
