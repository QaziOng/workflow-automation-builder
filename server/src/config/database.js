import mongoose from "mongoose";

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

  console.log("MongoDB connected successfully");
}
