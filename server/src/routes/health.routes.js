import { Router } from "express";
import mongoose from "mongoose";

const router = Router();

router.get("/", async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return res.status(503).json({
        success: false,
        message: "Database connection is unavailable",
        database: "disconnected",
      });
    }

    await mongoose.connection.db.admin().ping();

    return res.status(200).json({
      success: true,
      message: "API and database are healthy",
      database: "connected",
    });
  } catch {
    return res.status(503).json({
      success: false,
      message: "Database connection is unavailable",
      database: "disconnected",
    });
  }
});

export default router;
