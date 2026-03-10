import { Schema, model } from "mongoose";

const sessionSchema = new Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
    },
    employeeId: {
      type: String,
      required: true,
      ref: "Employee",
    },

    // Session timing
    startTime: {
      type: Date,
      default: Date.now,
    },
    endTime: Date,
    endReason: String,

    // Session metadata
    deviceInfo: {
      userAgent: String,
      ipAddress: String,
      platform: {
        type: String,
        enum: ["web", "desktop", "mobile"],
      },
      screenResolution: String,
      browserInfo: {
        name: String,
        version: String,
      },
      operatingSystem: String,
      deviceId: String,
    },
    deviceId: String,
    agentIp: String,
    agentPort: {
      type: Number,
      default: 17777,
    },
    agentLastSeen: Date,
    cameraAvailability: {
      camera_available: { type: Boolean, default: false },
      camera_disabled_reason: { type: String, default: "not_initialized" },
      lastUpdatedAt: { type: Date, default: Date.now },
    },
    keyboardEvents: [Schema.Types.Mixed],
    mouseEvents: [Schema.Types.Mixed],

    // Geographic info (if available)
    location: {
      country: String,
      region: String,
      city: String,
      timezone: String,
      coordinates: {
        latitude: Number,
        longitude: Number,
      },
    },

    // Session status
    status: {
      type: String,
      enum: ["active", "paused", "ended", "terminated", "expired", "locked"],
      default: "active",
    },

    // Monitoring configuration for this session
    monitoringConfig: {
      screenshotInterval: {
        type: Number,
        default: 10,
        min: 5,
        max: 300,
      }, // seconds
      cameraEnabled: { type: Boolean, default: true },
      keystrokeTracking: { type: Boolean, default: true },
      mouseTracking: { type: Boolean, default: true },
      fileTracking: { type: Boolean, default: true },
      privacyMode: { type: Boolean, default: false },
    },

    // Session statistics
    stats: {
      totalScreenshots: { type: Number, default: 0 },
      totalKeystroke: { type: Number, default: 0 },
      totalMouseClicks: { type: Number, default: 0 },
      totalFileAccess: { type: Number, default: 0 },
      totalApplicationSwitches: { type: Number, default: 0 },
      averageITSScore: { type: Number, default: 0, min: 0, max: 1 },
      highestITSScore: { type: Number, default: 0, min: 0, max: 1 },
      lowestITSScore: { type: Number, default: 0, min: 0, max: 1 },
      alertsGenerated: { type: Number, default: 0 },
      dataPointsCollected: { type: Number, default: 0 },
      idleTime: { type: Number, default: 0 }, // minutes
      activeTime: { type: Number, default: 0 }, // minutes
    },

    // Latest ITS score snapshot for the session
    itsScore: { type: Number, min: 0, max: 1, default: 0 },
    riskClass: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "low",
    },

    // Performance metrics
    performance: {
      averageTypingSpeed: { type: Number, default: 0 },
      averageMouseSpeed: { type: Number, default: 0 },
      focusTime: { type: Number, default: 0 }, // minutes spent focused
      distractionEvents: { type: Number, default: 0 },
      productivityScore: { type: Number, min: 0, max: 1, default: 0.5 },
    },

    // Session quality metrics
    quality: {
      dataCompleteness: { type: Number, min: 0, max: 1, default: 1 },
      connectionStability: { type: Number, min: 0, max: 1, default: 1 },
      cameraUptime: { type: Number, min: 0, max: 1, default: 1 },
      trackingAccuracy: { type: Number, min: 0, max: 1, default: 1 },
    },

    // Session events log
    events: [
      {
        timestamp: Date,
        type: {
          type: String,
          enum: [
            "session_start",
            "session_pause",
            "session_resume",
            "session_end",
            "screenshot_taken",
            "alert_generated",
            "connection_lost",
            "connection_restored",
            "camera_on",
            "camera_off",
            "privacy_mode_on",
            "privacy_mode_off",
          ],
        },
        description: String,
        metadata: Schema.Types.Mixed,
        _id: false,
      },
    ],

    // Breaks taken during session
    breaks: [
      {
        startTime: Date,
        endTime: Date,
        duration: Number, // minutes
        type: {
          type: String,
          enum: ["short", "lunch", "meeting", "bathroom", "other"],
        },
        _id: false,
      },
    ],

    // Last heartbeat from client
    lastHeartbeat: {
      type: Date,
      default: Date.now,
    },

    // Session notes (employee can add)
    notes: [
      {
        timestamp: { type: Date, default: Date.now },
        note: String,
        type: {
          type: String,
          enum: ["general", "issue", "feedback", "reminder"],
        },
        _id: false,
      },
    ],

    // Network information
    network: {
      connectionType: {
        type: String,
        enum: ["ethernet", "wifi", "cellular", "unknown"],
      },
      networkName: String,
      isVPN: Boolean,
      bandwidth: Number, // Mbps
      latency: Number, // ms
    },

    // Session access control
    lockReason: {
      type: String,
    },

    // Optional behavior event log
    behaviorEvents: [
      {
        timestamp: { type: Date, default: Date.now },
        data: Schema.Types.Mixed,
        _id: false,
      },
    ],

    // Captured screenshots metadata
    screenshots: [
      {
        fileName: String,
        filePath: String,
        artifactId: String,
        type: { type: String, enum: ["screen_capture", "webcam"] },
        fileSize: Number,
        capturedAt: Date,
        activeWindow: String,
        redacted: { type: Boolean, default: true },
        _id: false,
      },
    ],

    // Latest evidence summary
    evidenceSummary: {
      lastArtifactId: String,
      lastAnalyzedAt: Date,
      lastRuleCodes: [String],
    },
  },


  {
    timestamps: true,
  }
);

// Indexes for efficient queries
sessionSchema.index({ employeeId: 1, startTime: -1 });
sessionSchema.index({ sessionId: 1 });
sessionSchema.index({ status: 1 });
sessionSchema.index({ lastHeartbeat: -1 });
sessionSchema.index({ startTime: -1 });

// Virtual for session duration
sessionSchema.virtual("duration").get(function () {
  const end = this.endTime || new Date();
  return Math.round((end - this.startTime) / (1000 * 60)); // minutes
});

// Virtual for session duration in hours
sessionSchema.virtual("durationHours").get(function () {
  return Math.round((this.duration / 60) * 10) / 10; // hours with 1 decimal
});

// Method to check if session is expired
sessionSchema.methods.isExpired = function () {
  const timeout = parseInt(process.env.SESSION_TIMEOUT) || 1800; // 30 minutes
  const now = new Date();
  const timeSinceHeartbeat = (now - this.lastHeartbeat) / 1000; // seconds
  return timeSinceHeartbeat > timeout;
};

// Method to add event to session
sessionSchema.methods.addEvent = function (type, description, metadata = {}) {
  this.events.push({
    timestamp: new Date(),
    type: type,
    description: description,
    metadata: metadata,
  });

  // Keep only last 100 events
  if (this.events.length > 100) {
    this.events = this.events.slice(-100);
  }

  return this.save();
};

// Method to add break
sessionSchema.methods.addBreak = function (startTime, endTime, type = "short") {
  const duration = Math.round((endTime - startTime) / (1000 * 60)); // minutes

  this.breaks.push({
    startTime: startTime,
    endTime: endTime,
    duration: duration,
    type: type,
  });

  return this.save();
};

// Method to update heartbeat
sessionSchema.methods.updateHeartbeat = function () {
  this.lastHeartbeat = new Date();
  return this.save();
};

// Method to get session summary for employee
sessionSchema.methods.getEmployeeSummary = function () {
  return {
    sessionId: this.sessionId,
    startTime: this.startTime,
    duration: this.duration,
    status: this.status,
    monitoringConfig: {
      cameraEnabled: this.monitoringConfig.cameraEnabled,
      screenshotInterval: this.monitoringConfig.screenshotInterval,
    },
    performance: {
      averageTypingSpeed: this.performance.averageTypingSpeed,
      averageMouseSpeed: this.performance.averageMouseSpeed,
      productivityScore: this.performance.productivityScore,
    },
    breaks: this.breaks.length,
    notes: this.notes.filter((note) => note.type === "general").length,
  };
};

// Static method to find active sessions
sessionSchema.statics.findActiveSessions = function () {
  const timeout = parseInt(process.env.SESSION_TIMEOUT) || 1800;
  const cutoff = new Date(Date.now() - timeout * 1000);

  return this.find({
    status: "active",
    lastHeartbeat: { $gte: cutoff },
  });
};

// Static method to cleanup expired sessions
sessionSchema.statics.cleanupExpiredSessions = function () {
  const timeout = parseInt(process.env.SESSION_TIMEOUT) || 1800;
  const cutoff = new Date(Date.now() - timeout * 1000);

  return this.updateMany(
    {
      status: "active",
      lastHeartbeat: { $lt: cutoff },
    },
    {
      status: "expired",
      endTime: cutoff,
    }
  );
};

export default model("Session", sessionSchema);
