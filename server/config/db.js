import mongoose from "mongoose";
import { getServerConfig } from "./env.js";

export const getMongoUri = () => getServerConfig().mongoUri;

const connectDB = async () => {
  const connStr = getMongoUri();

  if (!connStr) {
    throw new Error("Missing required configuration: set MONGO_URI (or MONGODB_URI).");
  }

  mongoose.connection.on("error", (error) => {
    console.error("MongoDB connection error:", error.message);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB disconnected. Waiting for reconnect...");
  });

  try {
    await mongoose.connect(connStr, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log("MongoDB Connected");
    return mongoose.connection;
  } catch (error) {
    console.error("DB startup failed:", error.message);
    throw error;
  }
};

export default connectDB;

