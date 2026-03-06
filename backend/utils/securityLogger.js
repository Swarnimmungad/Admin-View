import SecurityLog from "../models/SecurityLog.js";
import { logger } from "./logger.js";

export async function securityLog({
  level = "INFO",
  category = "SYSTEM",
  employeeId = "",
  deviceId = "",
  message = "",
  metadata = {},
} = {}) {
  const normalizedLevel = String(level || "INFO").toUpperCase();
  const normalizedCategory = String(category || "SYSTEM").toUpperCase();
  try {
    await SecurityLog.create({
      level: normalizedLevel,
      category: normalizedCategory,
      employeeId: employeeId || undefined,
      deviceId,
      message: message || "security_event",
      metadata: metadata || {},
    });
  } catch (error) {
    logger.warn("security_log_persist_failed", {
      message: error?.message || "unknown",
      category: normalizedCategory,
      employeeId,
    });
  }

  if (normalizedLevel === "CRITICAL") {
    logger.error("security_event_critical", {
      category: normalizedCategory,
      employeeId,
      details: message,
      metadata,
    });
    return;
  }
  if (normalizedLevel === "WARN") {
    logger.warn("security_event_warn", {
      category: normalizedCategory,
      employeeId,
      details: message,
      metadata,
    });
    return;
  }
  logger.info("security_event_info", {
    category: normalizedCategory,
    employeeId,
    details: message,
    metadata,
  });
}
