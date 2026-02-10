import pkg from "jsonwebtoken";
const { verify } = pkg;
import Employee from "../models/Employee.js";
import Session from "../models/Session.js";
import rateLimit from "express-rate-limit";
// Employee authentication middleware
const employeeAuth = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        message: "Access denied. No authentication token provided.",
        code: "NO_TOKEN",
      });
    }

    // Verify JWT token
    const decoded = verify(token, process.env.JWT_SECRET);

    // Check if user is employee
    if (decoded.role !== "employee") {
      return res.status(403).json({
        message: "Access denied. Employee access only.",
        code: "FORBIDDEN",
      });
    }

    // Find employee in database
    const employee = await Employee.findById(decoded.id).select("-password");
    if (!employee || !employee.isActive) {
      return res.status(401).json({
        message: "Invalid token or inactive employee account.",
        code: "INVALID_EMPLOYEE",
      });
    }

    // Check if employee is blocked or suspended
    if (["blocked", "suspended"].includes(employee.status)) {
      return res.status(403).json({
        message: `Account is ${employee.status}. Contact administrator.`,
        code: "ACCOUNT_BLOCKED",
      });
    }

    // Update last activity
    employee.lastActivity = new Date();
    await employee.save();

    // Attach employee to request
    req.employee = employee;
    req.user = employee; // For compatibility

    next();
  } catch (error) {
    console.error("Employee auth error:", error);

    // Handle specific JWT errors
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        message: "Invalid authentication token.",
        code: "INVALID_TOKEN",
      });
    } else if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        message: "Authentication token has expired.",
        code: "TOKEN_EXPIRED",
      });
    } else {
      return res.status(500).json({
        message: "Authentication service error.",
        code: "AUTH_ERROR",
      });
    }
  }
};

// Optional employee authentication (for public endpoints that can benefit from employee context)
const optionalEmployeeAuth = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return next(); // Continue without authentication
    }

    const decoded = verify(token, process.env.JWT_SECRET);

    if (decoded.role === "employee") {
      const employee = await Employee.findById(decoded.id).select("-password");
      if (
        employee &&
        employee.isActive &&
        !["blocked", "suspended"].includes(employee.status)
      ) {
        req.employee = employee;
        req.user = employee;
      }
    }

    next();
  } catch (error) {
    // Ignore authentication errors in optional auth
    next();
  }
};

// Session validation middleware
const validateSession = async (req, res, next) => {
  try {
    const sessionId = req.header("X-Session-ID");

    if (!sessionId) {
      return res.status(400).json({
        message: "Session ID is required.",
        code: "NO_SESSION_ID",
      });
    }

    const session = await Session.findOne({
      sessionId: sessionId,
      employeeId: req.employee.employeeId,
      status: "active",
    });

    if (!session) {
      return res.status(404).json({
        message: "Active session not found.",
        code: "SESSION_NOT_FOUND",
      });
    }

    // Check if session is expired
    if (session.isExpired()) {
      session.status = "expired";
      session.endTime = new Date();
      await session.save();

      return res.status(401).json({
        message: "Session has expired. Please start a new session.",
        code: "SESSION_EXPIRED",
      });
    }

    // Update session heartbeat
    await session.updateHeartbeat();
    req.session = session;

    next();
  } catch (error) {
    console.error("Session validation error:", error);
    res.status(500).json({
      message: "Session validation error.",
      code: "SESSION_ERROR",
    });
  }
};

// Rate limiting for different endpoint types
function createRateLimiter(windowMs, max, message) {
  return rateLimit({
    windowMs: windowMs,
    max: max,
    message: {
      error: "Rate limit exceeded",
      message: message,
      retryAfter: Math.ceil(windowMs / 1000),
    },
    standardHeaders: true,
    legacyHeaders: false,
    // Skip successful requests from rate limiting
    skip: (req, res) => res.statusCode < 400,
  });
}

// Different rate limits for different operations
const rateLimiters = {
  // Login attempts - strict
  login: createRateLimiter(
    15 * 60 * 1000, // 15 minutes
    5, // 5 attempts
  ),

  // General API - moderate
  api: createRateLimiter(
    15 * 60 * 1000, // 15 minutes
    1000, // 1000 requests
    "Too many API requests, please slow down"
  ),

  // Tracking data - lenient (high frequency)
  tracking: createRateLimiter(
    1 * 60 * 1000, // 1 minute
    100, // 100 requests per minute
    "Too many tracking requests, please reduce frequency"
  ),

  // File uploads - moderate
  upload: createRateLimiter(
    10 * 60 * 1000, // 10 minutes
    20, // 20 uploads
    "Too many file uploads, please wait before uploading more"
  ),
};

// Employee status check middleware
const checkEmployeeStatus = (allowedStatuses = ["active", "monitoring"]) => {
  return (req, res, next) => {
    if (!req.employee) {
      return res.status(401).json({
        message: "Authentication required.",
        code: "AUTH_REQUIRED",
      });
    }

    if (!allowedStatuses.includes(req.employee.status)) {
      return res.status(403).json({
        message: `Access denied. Current status: ${req.employee.status}`,
        code: "STATUS_RESTRICTED",
      });
    }

    next();
  };
};

// Privacy mode check
const checkPrivacyMode = async (req, res, next) => {
  try {
    if (!req.employee) {
      return next();
    }

    // If employee has privacy mode enabled, restrict certain operations
    if (req.employee.monitoringSettings?.privacyMode) {
      const restrictedPaths = ["/screenshot", "/camera-data"];
      const isRestricted = restrictedPaths.some((path) =>
        req.path.includes(path)
      );

      if (isRestricted) {
        return res.status(403).json({
          message: "Operation not allowed in privacy mode.",
          code: "PRIVACY_MODE_ACTIVE",
        });
      }
    }

    next();
  } catch (error) {
    console.error("Privacy mode check error:", error);
    next(); // Continue on error
  }
};

// Request logging for debugging
const requestLogger = (req, res, next) => {
  if (process.env.NODE_ENV === "development") {
  }
  next();
};

// Error handling for authentication middleware
const authErrorHandler = (error, req, res, next) => {
  if (error.name === "UnauthorizedError") {
    return res.status(401).json({
      message: "Invalid authentication token.",
      code: "INVALID_TOKEN",
    });
  }
  next(error);
};

export default {
  employeeAuth,
  optionalEmployeeAuth,
  validateSession,
  rateLimiters,
  checkEmployeeStatus,
  checkPrivacyMode,
  requestLogger,
  authErrorHandler,
};
