const asBoolean = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
};

export const getEnvValue = (...keys) => {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }

  return "";
};

export const normalizeOrigin = (value) => {
  if (typeof value !== "string") {
    return "";
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  try {
    const parsed = new URL(trimmed);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return "";
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
};

export const isProduction = () => (process.env.NODE_ENV || "").trim().toLowerCase() === "production";

export const isStrongAdminKey = (value) => {
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  if (trimmed.length < 32) {
    return false;
  }

  const hasUpper = /[A-Z]/.test(trimmed);
  const hasLower = /[a-z]/.test(trimmed);
  const hasDigit = /\d/.test(trimmed);
  const hasSpecial = /[^A-Za-z0-9]/.test(trimmed);

  return hasUpper && hasLower && hasDigit && hasSpecial;
};

export const getServerConfig = () => {
  const allowedOrigins = (getEnvValue("CORS_ALLOWED_ORIGINS", "FRONTEND_ORIGINS") || "")
    .split(",")
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);

  const mongoUri = getEnvValue("MONGO_URI", "MONGODB_URI") || (!isProduction() ? "mongodb://127.0.0.1:27017/govservices" : "");
  const adminWriteEnabled = asBoolean(getEnvValue("ADMIN_WRITE_ENABLED"), false);
  const adminApiKey = getEnvValue("ADMIN_API_KEY", "ADMIN_TOKEN");

  return {
    port: Number.parseInt(getEnvValue("PORT") || "5000", 10) || 5000,
    mongoUri,
    allowedOrigins,
    adminWriteEnabled,
    adminApiKey,
  };
};

export const validateServerConfig = () => {
  const config = getServerConfig();

  if (isProduction() && !config.mongoUri) {
    throw new Error("Missing required configuration for production: set MONGO_URI (or the compatibility alias MONGODB_URI). The server will not start without a configured MongoDB URI.");
  }

  if (config.adminWriteEnabled && !config.adminApiKey) {
    throw new Error("ADMIN_WRITE_ENABLED=true requires a non-empty ADMIN_API_KEY value.");
  }

  if (config.adminWriteEnabled && !isStrongAdminKey(config.adminApiKey)) {
    throw new Error("ADMIN_WRITE_ENABLED=true requires ADMIN_API_KEY to be at least 32 characters and include uppercase, lowercase, numbers, and symbols.");
  }

  return config;
};
