import { Schema, model } from "mongoose";
import pkg from "bcryptjs";
import { getBreachThreshold } from "../utils/breachThreshold.js";
const { genSalt, hash, compare } = pkg;

const employeeSchema = new Schema(
  {
    employeeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxLength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please enter a valid email"],
    },
    password: {
      type: String,
      required: true,
      minLength: 6,
    },
    department: {
      type: String,
      required: true,
      enum: [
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
      ],
    },
    position: {
      type: String,
      required: true,
      maxLength: 100,
    },
    status: {
      type: String,
      enum: ["active", "monitoring", "blocked", "offline", "suspended"],
      default: "active",
    },
    riskLevel: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "low",
    },
    itsScore: {
      current: {
        type: Number,
        default: 0,
        min: 0,
        max: 1,
        set: (v) => Math.round(v * 1000) / 1000, // Round to 3 decimal places
      },
      average: {
        type: Number,
        default: 0,
        min: 0,
        max: 1,
        set: (v) => Math.round(v * 1000) / 1000,
      },
      history: [
        {
          score: {
            type: Number,
            min: 0,
            max: 1,
            set: (v) => Math.round(v * 1000) / 1000,
          },
          timestamp: { type: Date, default: Date.now },
          factors: [
            {
              parameter: String,
              score: Number,
              weight: Number,
              impact: Number,
              severity: String,
              _id: false,
            },
          ],
          _id: false,
        },
      ],
    },
    lastActivity: {
      type: Date,
      default: Date.now,
    },
    lastSeen: {
      type: Date,
      default: Date.now,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    currentSessionId: {
      type: String,
      default: null,
    },
    sessionStarted: {
      type: Date,
      default: null,
    },
    workSchedule: {
      startTime: { type: String, default: "09:00" },
      endTime: { type: String, default: "18:00" },
      timezone: { type: String, default: "UTC" },
      workDays: {
        type: [String],
        default: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      },
    },
    monitoringSettings: {
      cameraEnabled: { type: Boolean, default: true },
      behavioralTracking: { type: Boolean, default: true },
      fileTracking: { type: Boolean, default: true },
      screenshotFrequency: { type: Number, default: 10, min: 5, max: 60 }, // seconds
      privacyMode: { type: Boolean, default: false },
    },
    personalInfo: {
      phone: String,
      emergencyContact: String,
      hireDate: Date,
      employeeType: {
        type: String,
        enum: ["full-time", "part-time", "contractor", "intern"],
        default: "full-time",
      },
    },
    preferences: {
      language: { type: String, default: "en" },
      theme: { type: String, enum: ["light", "dark"], default: "light" },
      notifications: {
        email: { type: Boolean, default: true },
        browser: { type: Boolean, default: true },
        wellness: { type: Boolean, default: true },
      },
    },
    statistics: {
      totalSessions: { type: Number, default: 0 },
      totalScreenshots: { type: Number, default: 0 },
      averageSessionDuration: { type: Number, default: 0 },
      lastLogin: Date,
      loginCount: { type: Number, default: 0 },
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: function (doc, ret) {
        delete ret.password;
        return ret;
      },
    },
  }
);

// Index for better query performance
employeeSchema.index({ employeeId: 1 });
employeeSchema.index({ email: 1 });
employeeSchema.index({ status: 1 });
employeeSchema.index({ riskLevel: 1 });
employeeSchema.index({ lastActivity: -1 });
employeeSchema.index({ lastSeen: -1 });
employeeSchema.index({ workspaceId: 1 });

// Hash password before saving
employeeSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  try {
    const rounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const salt = await genSalt(rounds);
    this.password = await hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Compare password method
employeeSchema.methods.comparePassword = async function (candidatePassword) {
  try {
    return await compare(candidatePassword, this.password);
  } catch (error) {
    throw new Error("Password comparison failed");
  }
};

// Update risk level based on ITS score
employeeSchema.methods.updateRiskLevel = function () {
  const score = this.itsScore.current;
  const breachThreshold = getBreachThreshold();
  if (score >= 0.85) this.riskLevel = "critical";
  else if (score >= breachThreshold) this.riskLevel = "high";
  else if (score >= 0.3) this.riskLevel = "medium";
  else this.riskLevel = "low";
  return this.riskLevel;
};

// Add ITS score to history
employeeSchema.methods.addScoreToHistory = function (score, factors = []) {
  this.itsScore.history.push({
    score: score,
    timestamp: new Date(),
    factors: factors,
  });

  // Keep only last 100 entries
  if (this.itsScore.history.length > 100) {
    this.itsScore.history = this.itsScore.history.slice(-100);
  }

  // Update average
  const scores = this.itsScore.history.map((h) => h.score);
  this.itsScore.average = scores.reduce((a, b) => a + b, 0) / scores.length;

  return this;
};

// Check if employee is online (active in last 5 minutes)
employeeSchema.methods.isCurrentlyOnline = function () {
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  return this.isOnline === true || this.lastSeen > fiveMinutesAgo || this.lastActivity > fiveMinutesAgo;
};

// Get safe profile for employee view
employeeSchema.methods.getSafeProfile = function () {
  return {
    employeeId: this.employeeId,
    name: this.name,
    email: this.email,
    department: this.department,
    position: this.position,
    status: this.status,
    workSchedule: this.workSchedule,
    monitoringSettings: {
      cameraEnabled: this.monitoringSettings.cameraEnabled,
      screenshotFrequency: this.monitoringSettings.screenshotFrequency,
    },
    preferences: this.preferences,
    lastActivity: this.lastActivity,
    statistics: {
      totalSessions: this.statistics.totalSessions,
      lastLogin: this.statistics.lastLogin,
    },
  };
};

export default model("Employee", employeeSchema);
