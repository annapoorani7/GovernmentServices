import dotenv from "dotenv";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import path from "node:path";

import connectDB from "./config/db.js";
import { getServerConfig, validateServerConfig } from "./config/env.js";

dotenv.config();

const { default: app } = await import("./app.js");

let server;
let shutdownStarted = false;

export const getServerInstance = () => server;

export const shutdownServer = async (signal = "SIGTERM", targetServer = server) => {
  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;
  console.log(`${signal} received. Shutting down server...`);

  const closeServer = new Promise((resolve) => {
    if (!targetServer) {
      return resolve();
    }

    targetServer.close((error) => {
      if (error) {
        console.error("HTTP server shutdown error:", error.message);
      }
      resolve();
    });
  });

  const shutdownTimeout = setTimeout(() => {
    console.error("Server shutdown exceeded the timeout; forcing process exit.");
    process.exit(1);
  }, 15000);

  try {
    await closeServer;
  } finally {
    clearTimeout(shutdownTimeout);
    try {
      await mongoose.disconnect();
      console.log("MongoDB disconnected cleanly.");
    } catch (error) {
      console.error("MongoDB shutdown error:", error.message);
    }
    process.exitCode = 0;
  }
};

export const startServer = async ({ dbConnector = connectDB, appInstance = app } = {}) => {
  try {
    validateServerConfig();
    await dbConnector();

    const { port } = getServerConfig();
    server = appInstance.listen(port, "0.0.0.0", () => {
      console.log(`Server running on port ${port}`);
    });

    process.on("SIGINT", () => {
      shutdownServer("SIGINT");
    });
    process.on("SIGTERM", () => {
      shutdownServer("SIGTERM");
    });
  } catch (error) {
    console.error("Startup failed:", error.message);
    process.exit(1);
  }
};

const isDirectRun = () => {
  const currentFile = fileURLToPath(import.meta.url);
  return process.argv[1] && path.resolve(process.argv[1]) === currentFile;
};

if (isDirectRun()) {
  startServer();
}

export default app;
