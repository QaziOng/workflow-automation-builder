import mongoose from "mongoose";
import Company from "./company.model.js";
import CompanyTeam from "./company-team.model.js";
import CompanyMembership from "./company-membership.model.js";

const workflowSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
      index: true,
    },
    teamId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyTeam",
      default: null,
      index: true,
    },
    assignedUserIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],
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

workflowSchema.pre("validate", async function validateCompanyAssignment() {
  if (!this.companyId) {
    if (this.teamId || this.assignedUserIds.length) {
      this.invalidate(
        "companyId",
        "Teams and assignees require company ownership",
      );
    }
    return;
  }

  if (!(await Company.exists({ _id: this.companyId }))) {
    this.invalidate("companyId", "Company does not exist");
    return;
  }
  if (
    this.teamId &&
    !(await CompanyTeam.exists({
      _id: this.teamId,
      companyId: this.companyId,
    }))
  ) {
    this.invalidate("teamId", "Team must belong to the workflow company");
  }
  if (this.assignedUserIds.length) {
    const memberships = await CompanyMembership.find({
      companyId: this.companyId,
      userId: { $in: this.assignedUserIds },
    }).select("userId teamId");
    if (memberships.length !== this.assignedUserIds.length) {
      this.invalidate(
        "assignedUserIds",
        "Every assignee must be a member of the workflow company",
      );
    } else if (
      this.teamId &&
      memberships.some(
        (membership) => membership.teamId?.toString() !== this.teamId.toString(),
      )
    ) {
      this.invalidate(
        "assignedUserIds",
        "Assignees must belong to the workflow team",
      );
    }
  }
});

workflowSchema.virtual("hasWebhookCredential").get(function hasWebhookCredential() {
  return Boolean(this.webhookTokenHash);
});

workflowSchema.index(
  { webhookTokenHash: 1 },
  { name: "unique_webhook_token_hash", unique: true, sparse: true },
);

const Workflow = mongoose.model("Workflow", workflowSchema);

export default Workflow;
