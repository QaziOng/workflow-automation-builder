import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
  {
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
      immutable: true,
    },
    action: {
      type: String,
      enum: [
        "company.application.approved",
        "company.application.denied",
        "company.application.denial_notified",
        "company.application.claimed",
        "company.invitation.revoked",
        "company.status.changed",
        "company.team.created",
        "company.member.invited",
        "company.member.joined",
        "company.member.access_changed",
        "company.member.removed",
      ],
      required: true,
      immutable: true,
    },
    targetType: {
      type: String,
      enum: [
        "company_application",
        "company",
        "company_team",
        "company_invitation",
        "company_membership",
      ],
      required: true,
      immutable: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
      immutable: true,
    },
    result: {
      type: String,
      enum: ["success", "failure"],
      required: true,
      immutable: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      immutable: true,
    },
  },
  { timestamps: true },
);

auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ actorUserId: 1, createdAt: -1 });

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

export default AuditLog;
