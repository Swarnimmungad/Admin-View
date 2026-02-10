import { Schema, model } from "mongoose";

const employeeVisibleParametersSchema = new Schema(
  {
    employeeId: {
      type: String,
      required: true,
      ref: "Employee",
    },
    sessionId: {
      type: String,
      required: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },

    // Safe parameters employees can see
    safeParameters: {
      // Typing metrics (safe to show)
      typingSpeed: {
        value: {
          type: Number,
          min: 0,
          max: 200,
          set: (v) => Math.round(v * 10) / 10, // Round to 1 decimal
        },
        status: {
          type: String,
          enum: ["normal", "slow", "fast"],
          default: "normal",
        },
        trend: {
          type: String,
          enum: ["stable", "improving", "declining"],
          default: "stable",
        },
      },

      // Mouse metrics (safe to show)
      mouseSpeed: {
        value: {
          type: Number,
          min: 0,
          max: 1000,
          set: (v) => Math.round(v * 10) / 10,
        },
        status: {
          type: String,
          enum: ["normal", "slow", "fast"],
          default: "normal",
        },
        trend: {
          type: String,
          enum: ["stable", "improving", "declining"],
          default: "stable",
        },
      },

      // Rhythm metrics (simplified for employee)
      typingRhythm: {
        value: {
          type: Number,
          min: 0,
          max: 100,
          set: (v) => Math.round(v * 10) / 10,
        },
        status: {
          type: String,
          enum: ["consistent", "irregular"],
          default: "consistent",
        },
        description: {
          type: String,
          default: "Your typing pattern consistency",
        },
      },

      // Session metrics (safe to show)
      sessionDuration: {
        value: { type: Number, min: 0 }, // minutes
        status: {
          type: String,
          enum: ["normal", "short", "long"],
          default: "normal",
        },
        recommendation: String,
      },

      // Application usage (general categories only)
      appUsageTime: {
        value: { type: Number, min: 0 }, // minutes in current session
        topApps: [
          {
            name: String, // Only show safe category names
            time: Number, // time in minutes
            category: {
              type: String,
              enum: [
                "Office",
                "Browser",
                "Communication",
                "Development",
                "Other",
              ],
            },
            _id: false,
          },
        ],
        recommendation: String,
      },

      // Break patterns (wellness indicator)
      breakPatterns: {
        lastBreak: Date,
        breakFrequency: { type: Number, min: 0 }, // breaks per hour
        recommendation: String,
      },
    },

    // System status (what employee should know)
    systemStatus: {
      cameraEnabled: { type: Boolean, default: false },
      monitoringActive: { type: Boolean, default: true },
      connectionStatus: {
        type: String,
        enum: ["online", "offline", "unstable"],
        default: "online",
      },
      lastSync: { type: Date, default: Date.now },
      dataQuality: {
        type: String,
        enum: ["good", "fair", "poor"],
        default: "good",
      },
    },

    // Wellness indicators (positive framing, no risk scores)
    wellnessIndicators: {
      overallStatus: {
        type: String,
        enum: ["excellent", "good", "attention", "review_needed"],
        default: "good",
      },
      tip: {
        type: String,
        default: "Keep up the good work!",
      },
      recommendation: String,
      focusLevel: {
        type: String,
        enum: ["high", "moderate", "low"],
        default: "moderate",
      },
      stressIndicators: {
        level: {
          type: String,
          enum: ["low", "moderate", "high"],
          default: "low",
        },
        suggestion: String,
      },
      productivityTip: String,
    },

    // Performance metrics (employee-friendly)
    performance: {
      efficiency: {
        type: String,
        enum: ["excellent", "good", "average", "needs_improvement"],
        default: "good",
      },
      consistency: {
        type: String,
        enum: ["very_consistent", "consistent", "variable"],
        default: "consistent",
      },
      improvementAreas: [String],
      strengths: [String],
    },

    // Processing metadata
    processed: {
      type: Boolean,
      default: false,
    },
    processingTime: {
      type: Number, // milliseconds
      default: 0,
    },
    dataSource: {
      type: String,
      default: "real-time-tracking",
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
employeeVisibleParametersSchema.index({ employeeId: 1, timestamp: -1 });
employeeVisibleParametersSchema.index({ sessionId: 1 });
employeeVisibleParametersSchema.index({ timestamp: -1 });
employeeVisibleParametersSchema.index({ processed: 1 });

// TTL index to automatically cleanup old data (90 days)
employeeVisibleParametersSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 90 * 24 * 60 * 60 }
);

// Virtual for session duration in hours
employeeVisibleParametersSchema
  .virtual("sessionDurationHours")
  .get(function () {
    return this.safeParameters.sessionDuration.value / 60;
  });

// Method to get wellness summary
employeeVisibleParametersSchema.methods.getWellnessSummary = function () {
  return {
    overallStatus: this.wellnessIndicators.overallStatus,
    tip: this.wellnessIndicators.tip,
    focusLevel: this.wellnessIndicators.focusLevel,
    stressLevel: this.wellnessIndicators.stressIndicators.level,
    recommendation: this.wellnessIndicators.recommendation,
  };
};

// Method to get performance summary
employeeVisibleParametersSchema.methods.getPerformanceSummary = function () {
  return {
    efficiency: this.performance.efficiency,
    consistency: this.performance.consistency,
    strengths: this.performance.strengths,
    improvementAreas: this.performance.improvementAreas,
  };
};

// Static method to get latest parameters for employee
employeeVisibleParametersSchema.statics.getLatestForEmployee = function (
  employeeId
) {
  return this.findOne({ employeeId }).sort({ timestamp: -1 });
};

// Static method to get history for employee
employeeVisibleParametersSchema.statics.getHistoryForEmployee = function (
  employeeId,
  days = 7
) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  return this.find({
    employeeId,
    timestamp: { $gte: startDate },
  }).sort({ timestamp: -1 });
};

export default model(
  "EmployeeVisibleParameters",
  employeeVisibleParametersSchema
);
