import mongoose from "mongoose";

const magicLinkSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    email: { type: String, required: true, lowercase: true, trim: true },
    tokenHash: { type: String, required: true, unique: true },
    authVersion: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true, autoIndex: false },
);

magicLinkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const MagicLink = mongoose.model("MagicLink", magicLinkSchema);

export default MagicLink;
