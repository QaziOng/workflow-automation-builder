import mongoose from "mongoose";

const companyInvitationSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    role: {
      type: String,
      enum: ["company_admin", "team_lead", "worker"],
      required: true,
    },
    teamId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyTeam",
      default: null,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    expiresAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["pending", "accepted", "revoked"],
      default: "pending",
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    acceptedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

companyInvitationSchema.index(
  { companyId: 1, email: 1 },
  {
    unique: true,
    name: "one_pending_company_invitation_per_email",
    partialFilterExpression: { status: "pending" },
  },
);

const CompanyInvitation = mongoose.model(
  "CompanyInvitation",
  companyInvitationSchema,
);

export default CompanyInvitation;
