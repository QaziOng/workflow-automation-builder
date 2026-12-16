import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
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
      unique: true,
      maxlength: 254,
    },
    role: {
      type: String,
      enum: ["user", "super_admin"],
      required: true,
      default: "user",
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    authVersion: {
      type: Number,
      required: true,
      default: 0,
    },
    isEmailVerified: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_document, result) {
        delete result.passwordHash;
        delete result.__v;
        return result;
      },
    },
    toObject: {
      transform(_document, result) {
        delete result.passwordHash;
        delete result.__v;
        return result;
      },
    },
  },
);

const User = mongoose.model("User", userSchema);

export default User;
