import mongoose from "mongoose";
import asyncHandler from "../middleware/asyncHandler.js";

export const getLiveness = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    status: "ok",
    message: "Server is running",
  });
});

export const getReadiness = asyncHandler(async (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  if (!isDbConnected) {
    return res.status(503).json({
      success: false,
      status: "not_ready",
      message: "Database is not ready",
      database: "disconnected",
    });
  }

  return res.status(200).json({
    success: true,
    status: "ready",
    message: "Government Services API is ready",
    database: "connected",
  });
});

export const getHealthStatus = asyncHandler(async (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  res.status(isDbConnected ? 200 : 503).json({
    success: isDbConnected,
    message: isDbConnected ? "Government Services API is healthy" : "Database is not ready",
    database: isDbConnected ? "connected" : "disconnected",
  });
});
