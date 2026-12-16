import mongoose from "mongoose";

const companyApplicationSchema = new mongoose.Schema(
  {
    companyName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    contactName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    activeEmail: {
      type: String,
      select: false,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "denied", "claimed"],
      required: true,
      default: "pending",
    },
    decisionBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    decisionAt: { type: Date, default: null },
    decisionNote: { type: String, default: "", maxlength: 1000 },
    invitationTokenHash: { type: String, select: false },
    invitationExpiresAt: { type: Date, default: null },
    invitationSentAt: { type: Date, default: null },
    denialNotifiedAt: { type: Date, default: null },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },
    claimedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

companyApplicationSchema.index(
  { activeEmail: 1 },
  {
    unique: true,
    sparse: true,
    name: "unique_active_company_application_email",
  },
);
companyApplicationSchema.index(
  { invitationTokenHash: 1 },
  {
    unique: true,
    sparse: true,
    name: "unique_company_invitation_token_hash",
  },
);
companyApplicationSchema.index(
  { status: 1, createdAt: -1 },
  { name: "company_applications_by_status" },
);

const CompanyApplication = mongoose.model(
  "CompanyApplication",
  companyApplicationSchema,
);

export default CompanyApplication;
