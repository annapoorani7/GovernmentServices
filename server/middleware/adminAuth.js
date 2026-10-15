import { timingSafeEqual } from "node:crypto";
import { getServerConfig } from "../config/env.js";

const compareSecrets = (provided, expected) => {
  if (typeof provided !== "string" || typeof expected !== "string") {
    return false;
  }

  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
};

export const requireAdminWrite = (req, res, next) => {
  const { adminWriteEnabled, adminApiKey } = getServerConfig();

  if (!adminWriteEnabled) {
    const error = new Error("Administrative write access is disabled on this deployment.");
    error.statusCode = 403;
    return next(error);
  }

  if (!adminApiKey) {
    const error = new Error("Admin write access is enabled but no secure admin key is configured.");
    error.statusCode = 500;
    return next(error);
  }

  const headerValue = req.get("x-admin-key") || req.get("X-Admin-Key");
  const authHeader = req.get("authorization") || "";
  const providedKey = headerValue || authHeader.replace(/^Bearer\s+/i, "");

  if (!providedKey || !compareSecrets(providedKey, adminApiKey)) {
    const error = new Error("Admin authorization required for write operations.");
    error.statusCode = 401;
    return next(error);
  }

  return next();
};

export default requireAdminWrite;
