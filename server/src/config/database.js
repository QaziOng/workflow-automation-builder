import mongoose from "mongoose";
import EmailVerification from "../models/email-verification.model.js";
import Execution from "../models/execution.model.js";
import MagicLink from "../models/magic-link.model.js";
import PasswordReset from "../models/password-reset.model.js";
import Schedule from "../models/schedule.model.js";
import ScheduledOccurrence from "../models/scheduled-occurrence.model.js";
import WorkflowExecutionLock from "../models/workflow-execution-lock.model.js";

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
    Execution.createIndexes(),
    MagicLink.createIndexes(),
    PasswordReset.createIndexes(),
    Schedule.createIndexes(),
    ScheduledOccurrence.createIndexes(),
    WorkflowExecutionLock.createIndexes(),
  ]);
  console.log("MongoDB connected successfully");
}
