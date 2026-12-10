import mongoose from "mongoose";

const emailVerificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    codeHash: { type: String, required: true },
    purpose: {
      type: String,
      enum: ["email_verification", "login"],
      required: true,
      default: "email_verification",
    },
    challengeHash: {
      type: String,
      required: function requiredForLogin() {
        return this.purpose === "login";
      },
    },
    authVersion: { type: Number },
    pendingEmail: {
      type: String,
      required: function requiredForEmailVerification() {
        return this.purpose === "email_verification";
      },
      lowercase: true,
      trim: true,
    },
    expiresAt: { type: Date, required: true },
    lastSentAt: { type: Date },
    attempts: { type: Number, required: true, default: 0 },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true, autoIndex: false },
);

emailVerificationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 },
);
emailVerificationSchema.index(
  { challengeHash: 1 },
  { unique: true, sparse: true },
);
emailVerificationSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { purpose: "login", consumedAt: null },
    name: "one_active_login_challenge_per_user",
  },
);

const EmailVerification = mongoose.model(
  "EmailVerification",
  emailVerificationSchema,
);

export default EmailVerification;
