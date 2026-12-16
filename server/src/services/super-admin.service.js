import User from "../models/user.model.js";

export async function promoteSuperAdmin(email) {
  if (typeof email !== "string" || !email.trim()) {
    throw new Error("A Super Admin email is required");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new Error(`No account exists for ${normalizedEmail}`);
  }
  if (!user.isEmailVerified) {
    throw new Error("The account email must be verified before promotion");
  }
  if (user.role === "super_admin") {
    return false;
  }

  user.role = "super_admin";
  user.authVersion += 1;
  await user.save();
  return true;
}
