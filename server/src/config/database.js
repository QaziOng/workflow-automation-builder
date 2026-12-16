import mongoose from "mongoose";
import AuditLog from "../models/audit-log.model.js";
import Company from "../models/company.model.js";
import CompanyApplication from "../models/company-application.model.js";
import CompanyInvitation from "../models/company-invitation.model.js";
import CompanyMembership from "../models/company-membership.model.js";
import CompanyTeam from "../models/company-team.model.js";
import EmailVerification from "../models/email-verification.model.js";
import Execution from "../models/execution.model.js";
import MagicLink from "../models/magic-link.model.js";
import PasswordReset from "../models/password-reset.model.js";
import Schedule from "../models/schedule.model.js";
import ScheduledOccurrence from "../models/scheduled-occurrence.model.js";
import WorkflowExecutionLock from "../models/workflow-execution-lock.model.js";

export async function backfillCompanyAdminCounts() {
  const companyAdminCounts = await CompanyMembership.aggregate([
    { $match: { role: "company_admin" } },
    { $group: { _id: "$companyId", count: { $sum: 1 } } },
  ]);
  await Promise.all(
    companyAdminCounts.map(({ _id, count }) =>
      Company.updateOne(
        { _id, companyAdminCount: { $exists: false } },
        { $set: { companyAdminCount: count } },
      ),
    ),
  );
  await Company.updateMany(
    { companyAdminCount: { $exists: false } },
    { $set: { companyAdminCount: 0 } },
  );
}

export async function connectDB() {
  const mongoURI = process.env.MONGODB_URI;

  if (!mongoURI) {
    throw new Error("MONGODB_URI is not defined");
  }

  try {
    await mongoose.connect(mongoURI, {
      serverSelectionTimeoutMS: 5000,
    });
  } catch {
    throw new Error(
      "Unable to connect to MongoDB. Check MONGODB_URI and database availability.",
    );
  }

  const collectionName = EmailVerification.collection.collectionName;
  const database = mongoose.connection.db;
  const collectionExists = await database
    .listCollections({ name: collectionName }, { nameOnly: true })
    .hasNext();

  if (collectionExists) {
    const indexes = await database.collection(collectionName).indexes();
    const expiryIndex = indexes.find((index) => index.key.expiresAt === 1);
    if (expiryIndex && expiryIndex.expireAfterSeconds !== 0) {
      await database.command({
        collMod: collectionName,
        index: { keyPattern: { expiresAt: 1 }, expireAfterSeconds: 0 },
      });
    }
  }

  await EmailVerification.createIndexes();
  await Promise.all([
    AuditLog.createIndexes(),
    Company.createIndexes(),
    CompanyApplication.createIndexes(),
    CompanyInvitation.createIndexes(),
    CompanyMembership.createIndexes(),
    CompanyTeam.createIndexes(),
    Execution.createIndexes(),
    MagicLink.createIndexes(),
    PasswordReset.createIndexes(),
    Schedule.createIndexes(),
    ScheduledOccurrence.createIndexes(),
    WorkflowExecutionLock.createIndexes(),
  ]);
  await backfillCompanyAdminCounts();
  console.log("MongoDB connected successfully");
}
