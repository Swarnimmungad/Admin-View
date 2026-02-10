import { body, param, query, validationResult } from "express-validator";
import { Types } from "mongoose";

// Generic validation result checker
const checkValidationResult = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      message: "Validation failed",
      errors: errors.array().map((error) => ({
        field: error.path,
        message: error.msg,
        value: error.value,
      })),
    });
  }
  next();
};

// Employee login validation
const validateEmployeeLogin = [
  body("email")
    .isEmail()
    .withMessage("Valid email is required")
    .normalizeEmail(),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters")
    .trim(),
  checkValidationResult,
];

// Employee registration validation
const validateEmployeeRegistration = [
  body("employeeId")
    .notEmpty()
    .withMessage("Employee ID is required")
    .isLength({ min: 3, max: 50 })
    .withMessage("Employee ID must be between 3 and 50 characters")
    .trim(),
  body("name")
    .notEmpty()
    .withMessage("Name is required")
    .isLength({ min: 2, max: 100 })
    .withMessage("Name must be between 2 and 100 characters")
    .trim(),
  body("email")
    .isEmail()
    .withMessage("Valid email is required")
    .normalizeEmail(),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters")
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage(
      "Password must contain at least one lowercase letter, one uppercase letter, and one number"
    ),
  body("department")
    .notEmpty()
    .withMessage("Department is required")
    .isIn([
      "IT Security",
      "Finance",
      "HR",
      "Marketing",
      "Sales",
      "Operations",
      "Development",
      "Admin",
      "Legal",
      "Support",
    ])
    .withMessage("Invalid department"),
  body("position")
    .notEmpty()
    .withMessage("Position is required")
    .isLength({ min: 2, max: 100 })
    .withMessage("Position must be between 2 and 100 characters")
    .trim(),
  checkValidationResult,
];

// Tracking data validation
const validateTrackingData = [
  body("sessionId")
    .optional()
    .isLength({ min: 10, max: 100 })
    .withMessage("Invalid session ID format"),
  body("keystrokeDynamics.typingSpeed")
    .optional()
    .isFloat({ min: 0, max: 200 })
    .withMessage("Typing speed must be between 0 and 200 WPM"),
  body("mouseMovement.speed")
    .optional()
    .isFloat({ min: 0, max: 2000 })
    .withMessage("Mouse speed must be between 0 and 2000 px/s"),
  body("sessionData.duration")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Session duration must be a positive number"),
  checkValidationResult,
];

// Session validation
const validateSession = [
  body("sessionId")
    .optional()
    .isLength({ min: 10, max: 100 })
    .withMessage("Invalid session ID format"),
  body("platform")
    .optional()
    .isIn(["web", "desktop", "mobile"])
    .withMessage("Platform must be web, desktop, or mobile"),
  body("screenResolution")
    .optional()
    .matches(/^\d{3,4}x\d{3,4}$/)
    .withMessage("Screen resolution must be in format WIDTHxHEIGHT"),
  checkValidationResult,
];

// Parameter validation for employee preferences
const validateEmployeePreferences = [
  body("workSchedule.startTime")
    .optional()
    .matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
    .withMessage("Start time must be in HH:MM format"),
  body("workSchedule.endTime")
    .optional()
    .matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
    .withMessage("End time must be in HH:MM format"),
  body("workSchedule.timezone")
    .optional()
    .isLength({ min: 3, max: 50 })
    .withMessage("Invalid timezone format"),
  body("preferences.language")
    .optional()
    .isIn(["en", "es", "fr", "de", "zh", "ja"])
    .withMessage("Unsupported language"),
  body("preferences.theme")
    .optional()
    .isIn(["light", "dark"])
    .withMessage("Theme must be light or dark"),
  checkValidationResult,
];

// MongoDB ObjectId validation
const validateObjectId = (fieldName) => [
  param(fieldName).custom((value) => {
    if (!Types.ObjectId.isValid(value)) {
      throw new Error("Invalid ID format");
    }
    return true;
  }),
  checkValidationResult,
];

// Query parameter validation
const validateQueryParams = [
  query("page")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Page must be a positive integer"),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage("Limit must be between 1 and 100"),
  query("timeRange")
    .optional()
    .isIn(["1h", "24h", "7d", "30d"])
    .withMessage("Time range must be 1h, 24h, 7d, or 30d"),
  checkValidationResult,
];

// File upload validation
const validateFileUpload = (req, res, next) => {
  if (!req.file) {
    return res.status(400).json({
      message: "No file uploaded",
      code: "NO_FILE",
    });
  }

  // Check file size (10MB limit)
  const maxSize = 10 * 1024 * 1024; // 10MB
  if (req.file.size > maxSize) {
    return res.status(400).json({
      message: "File size too large (max 10MB)",
      code: "FILE_TOO_LARGE",
    });
  }

  // Check file type for screenshots
  if (req.path.includes("screenshot")) {
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png"];
    if (!allowedTypes.includes(req.file.mimetype)) {
      return res.status(400).json({
        message: "Invalid file type. Only JPEG and PNG allowed for screenshots",
        code: "INVALID_FILE_TYPE",
      });
    }
  }

  next();
};

// Custom validation for behavioral data
const validateBehavioralData = (req, res, next) => {
  const data = req.body;

  // Check for required behavioral parameters
  const requiredParams = ["keystrokeDynamics", "mouseMovement", "sessionData"];
  const missingParams = requiredParams.filter((param) => !data[param]);

  if (missingParams.length > 0) {
    return res.status(400).json({
      message: "Missing required behavioral parameters",
      missingParams: missingParams,
      code: "MISSING_BEHAVIORAL_DATA",
    });
  }

  // Validate ITS score if present
  if (data.itsScore && data.itsScore.value) {
    if (data.itsScore.value < 0 || data.itsScore.value > 1) {
      return res.status(400).json({
        message: "ITS score must be between 0 and 1",
        code: "INVALID_ITS_SCORE",
      });
    }
  }

  next();
};

// Sanitize input data
const sanitizeInput = (req, res, next) => {
  // Remove potential XSS and injection attempts
  const sanitizeString = (str) => {
    if (typeof str !== "string") return str;
    return str
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
      .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
      .trim();
  };

  const sanitizeObject = (obj) => {
    if (typeof obj !== "object" || obj === null) return obj;

    for (let key in obj) {
      if (typeof obj[key] === "string") {
        obj[key] = sanitizeString(obj[key]);
      } else if (typeof obj[key] === "object") {
        obj[key] = sanitizeObject(obj[key]);
      }
    }
    return obj;
  };

  req.body = sanitizeObject(req.body);
  next();
};

export default {
  validateEmployeeLogin,
  validateEmployeeRegistration,
  validateTrackingData,
  validateSession,
  validateEmployeePreferences,
  validateObjectId,
  validateQueryParams,
  validateFileUpload,
  validateBehavioralData,
  sanitizeInput,
  checkValidationResult,
};
