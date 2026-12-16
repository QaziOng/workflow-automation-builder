import "dotenv/config";

import mongoose from "mongoose";

import { promoteSuperAdmin } from "../src/services/super-admin.service.js";

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL;
  if (!email) {
    throw new Error("Set SUPER_ADMIN_EMAIL to a verified account email");
  }
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }

  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  });

  try {
    const promoted = await promoteSuperAdmin(email);
    console.log(
      promoted
        ? `Promoted ${email.trim().toLowerCase()} to Super Admin`
        : `${email.trim().toLowerCase()} is already a Super Admin`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`Super Admin promotion failed: ${error.message}`);
  process.exitCode = 1;
});
