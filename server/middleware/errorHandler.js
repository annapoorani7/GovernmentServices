
/**
 * Centralized Express error handling middleware.
 * Avoids exposing submitted values and internal errors to API clients.
 */
const errorHandler = (err, req, res, next) => {
  if (process.env.NODE_ENV !== "production") {
    console.error("Error:", err);
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "Malformed JSON payload.",
    });
  }

  if (err.name === "CastError") {
    return res.status(400).json({
      success: false,
      message: "Invalid resource ID format.",
    });
  }

  if (err.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "A record with this value already exists.",
    });
  }

  if (err.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: "Invalid request data. Please check the submitted fields.",
    });
  }

  const requestedStatus = Number(err.statusCode);
  const statusCode =
    Number.isInteger(requestedStatus) &&
    requestedStatus >= 400 &&
    requestedStatus <= 599
      ? requestedStatus
      : 500;

  const isProduction = process.env.NODE_ENV === "production";
  const message =
    isProduction && statusCode >= 500
      ? "An unexpected server error occurred."
      : err.message || "Internal Server Error";

  return res.status(statusCode).json({
    success: false,
    message,
    ...(!isProduction && err.stack ? { stack: err.stack } : {}),
  });
};

export default errorHandler;
