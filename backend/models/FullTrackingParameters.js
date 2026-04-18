import { Schema, model } from "mongoose";

const fullTrackingParametersSchema = new Schema(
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

    // ALL 25 BEHAVIORAL PARAMETERS (COMPLETE TRACKING)

    // 1-5: Keystroke Dynamics
    keystrokeDynamics: {
      dwellTime: {
        type: Number,
        min: 0,
        max: 2000,
        description: "Average time key is held down (ms)",
      },
      flightTime: {
        type: Number,
        min: 0,
        max: 2000,
        description: "Time between key release and next key press (ms)",
      },
      typingSpeed: {
        type: Number,
        min: 0,
        max: 200,
        description: "Words per minute",
      },
      rhythmVariance: {
        type: Number,
        min: 0,
        max: 100,
        description: "Consistency in typing rhythm",
      },
      interKeyLatency: {
        type: Number,
        min: 0,
        max: 2000,
        description: "Time between consecutive keystrokes (ms)",
      },
      pressureDynamics: {
        type: Number,
        min: 0,
        max: 100,
        description: "Typing pressure variation",
      },
      accuracyRate: {
        type: Number,
        min: 0,
        max: 1,
        description: "Typing accuracy (0-1)",
      },
    },

    keystrokeDNA: {
      meanDigraphLatency: { type: Number, default: 0 },
      stdDigraphLatency: { type: Number, default: 0 },
      medianDigraphLatency: { type: Number, default: 0 },
      meanBurstLength: { type: Number, default: 0 },
      burstCount: { type: Number, default: 0 },
      pauseFrequency: { type: Number, default: 0 },
      meanPauseDuration: { type: Number, default: 0 },
      meanBackspaceInterval: { type: Number, default: 0 },
    },

    // 6-9: Mouse Movement
    mouseMovement: {
      speed: {
        type: Number,
        min: 0,
        max: 2000,
        description: "Mouse movement speed (pixels/second)",
      },
      clickPattern: {
        type: String,
        enum: ["single", "double", "triple", "drag", "right", "irregular"],
        default: "single",
        description: "Type of mouse click pattern",
      },
      scrollBehavior: {
        type: Number,
        min: 0,
        max: 50,
        description: "Scroll wheel usage frequency",
      },
      trajectoryPattern: {
        type: String,
        enum: ["straight", "curved", "erratic", "zigzag"],
        default: "straight",
        description: "Mouse movement trajectory",
      },
      clickForce: {
        type: Number,
        min: 0,
        max: 100,
        description: "Mouse click pressure",
      },
      hoverTime: {
        type: Number,
        min: 0,
        max: 30000,
        description: "Average time hovering over elements (ms)",
      },
    },

    // 10-13: File System Activity (COLLECTED BUT HIDDEN FROM EMPLOYEE)
    fileSystemActivity: {
      accessFrequency: {
        type: Number,
        min: 0,
        description: "Files accessed per hour",
      },
      pathPatterns: [
        {
          type: String,
          description: "File system paths accessed",
        },
      ],
      lastSevenFiles: [
        {
          filePath: String,
          fileName: String,
          accessTime: Date,
          operation: {
            type: String,
            enum: [
              "open",
              "modify",
              "create",
              "delete",
              "copy",
              "move",
              "rename",
              "read",
            ],
          },
          fileSize: Number,
          fileType: String,
          riskLevel: {
            type: String,
            enum: ["low", "medium", "high", "critical"],
            default: "low",
          },
          accessDuration: Number, // seconds
          _id: false,
        },
      ],
      fileOperations: {
        type: Number,
        min: 0,
        description: "Total file operations count",
      },
      downloadActivity: {
        downloadCount: { type: Number, default: 0 },
        uploadCount: { type: Number, default: 0 },
        totalDataTransferred: { type: Number, default: 0 }, // bytes
      },
    },

    // 14-16: External Device Activity (COLLECTED BUT HIDDEN FROM EMPLOYEE)
    externalDeviceActivity: {
      usbConnections: {
        type: Number,
        min: 0,
        description: "USB device connections count",
      },
      usbDataVolume: {
        type: Number,
        min: 0,
        description: "Data transferred to USB devices (MB)",
      },
      networkTransfers: {
        type: Number,
        min: 0,
        description: "Network data transfers (MB)",
      },
      deviceTypes: [
        {
          type: String,
          enum: [
            "usb-storage",
            "mobile-device",
            "external-drive",
            "printer",
            "camera",
            "other",
          ],
        },
      ],
      suspiciousDevices: [
        {
          deviceId: String,
          deviceName: String,
          connectionTime: Date,
          riskScore: Number,
        },
      ],
    },

    // 17-19: Visual Monitoring (COMPLETELY HIDDEN FROM EMPLOYEE)
    visualMonitoring: {
      screenshotCount: {
        type: Number,
        min: 0,
        description: "Screenshots taken in this session",
      },
      activeWindow: {
        type: String,
        description: "Current active application window",
      },
      contentRiskScore: {
        type: Number,
        min: 0,
        max: 1,
        description: "AI-calculated content risk score",
      },
      screenshots: [
        {
          id: String,
          timestamp: Date,
          filePath: String,
          riskScore: { type: Number, min: 0, max: 1 },
          contentAnalysis: {
            hasText: Boolean,
            hasSensitiveData: Boolean,
            dataTypes: [String],
            confidence: { type: Number, min: 0, max: 1 },
          },
          _id: false,
        },
      ],
      applicationUsage: [
        {
          appName: String,
          windowTitle: String,
          focusTime: Number, // seconds
          category: String,
        },
      ],
    },

    // 20-21: Camera Integration (STATUS ONLY FOR EMPLOYEE)
    cameraIntegration: {
      userPresent: {
        type: Boolean,
        default: true,
        description: "User detected by camera",
      },
      physicalBehaviorScore: {
        type: Number,
        min: 0,
        max: 1,
        description: "Physical behavior analysis score",
      },
      faceDetected: {
        type: Boolean,
        default: true,
        description: "Face detection status",
      },
      attentionScore: {
        type: Number,
        min: 0,
        max: 1,
        description: "Attention/focus level score",
      },
      postureChanges: {
        type: Number,
        min: 0,
        description: "Number of posture changes",
      },
      eyeMovement: {
        focusPoints: Number,
        screenTime: Number, // percentage of time looking at screen
        blinkRate: Number,
      },
      riskIndicators: {
        multipleUsers: { type: Boolean, default: false },
        phoneUsage: { type: Boolean, default: false },
        lookingAway: { type: Number, min: 0, max: 1 },
        suspiciousBehavior: { type: Boolean, default: false },
      },
    },

    // 22-23: Session & Time Analysis
    sessionData: {
      duration: {
        type: Number,
        min: 0,
        description: "Session duration in minutes",
      },
      breakFrequency: {
        type: Number,
        min: 0,
        description: "Breaks taken per hour",
      },
      loginTime: Date,
      lastActivity: Date,
      idleTime: { type: Number, default: 0 }, // minutes
      activeTime: { type: Number, default: 0 }, // minutes
      peakActivityHours: [Number], // hours of day (0-23)
    },

    // 24-25: System Usage
    systemUsage: {
      applicationPatterns: [
        {
          name: String,
          timeSpent: Number, // minutes
          windowTitle: String,
          category: String,
          productivityScore: Number,
          _id: false,
        },
      ],
      copyPasteActivity: {
        type: Number,
        min: 0,
        description: "Copy-paste operations count",
      },
      shortcutUsage: {
        count: Number,
        types: [String], // common shortcuts used
      },
      multitaskingLevel: {
        type: Number,
        min: 0,
        max: 10,
        description: "Number of concurrent applications",
      },
    },

    behavior: {
      type: Map,
      of: Schema.Types.Mixed,
      default: {},
    },

    // Calculated ITS Score (HIDDEN FROM EMPLOYEE)
    itsScore: {
      value: {
        type: Number,
        min: 0,
        max: 1,
        
        required: true,
        set: (v) => Math.round(v * 1000) / 1000,
      },
      
      riskLevel: {
        type: String,
        enum: ["low", "medium", "high", "critical"],
        required: true,
      },
      confidence: {
        type: Number,
        min: 0,
        max: 1,
        description: "Confidence in the ITS score calculation",
      },
      riskFactors: [
        {
          type: String,
          description: "Factors contributing to risk score",
        },
      ],
      parameterWeights: {
        keystroke: { type: Number, default: 0.3 },
        mouse: { type: Number, default: 0.15 },
        file: { type: Number, default: 0.25 },
        visual: { type: Number, default: 0.1 },
        camera: { type: Number, default: 0.05 },
        session: { type: Number, default: 0.05 },
        system: { type: Number, default: 0.1 },
      },
      previousScore: Number,
      trend: {
        type: String,
        enum: ['stable',
        'increasing',     // ✅ ADDED
        'decreasing',     // ✅ ADDED
        'up',
        'down',
        'rising',         // ✅ ADDED
        'falling',        // ✅ ADDED
        'neutral',        // ✅ ADDED
        'steady',         // ✅ ADDED
        'volatile'],
      },
    },

    browserExfilData: {
      suspiciousDomainDetected: { type: Boolean, default: false },
      detectedDomains: [{ type: String }],
      uploadRateKbps: { type: Number, default: 0 },
      exfilRisk: {
        type: String,
        enum: ["HIGH", "MEDIUM", "LOW", "CLEAR"],
        default: "CLEAR",
      },
    },

    headPoseData: {
      headDown: { type: Boolean, default: false },
      eyesLookingDown: { type: Boolean, default: false },
      pitchAngleDegrees: { type: Number, default: 0 },
      gazeScore: { type: Number, default: 0.5 },
      postureLabel: {
        type: String,
        enum: ["HEAD_DOWN", "NEUTRAL", "HEAD_UP"],
        default: "NEUTRAL",
      },
      sustainedHeadDownSeconds: { type: Number, default: 0 },
    },

    // Environmental Context
    context: {
      timeOfDay: {
        type: String,
        enum: ["morning", "afternoon", "evening", "night"],
      },
      dayOfWeek: {
        type: String,
        enum: [
          "monday",
          "tuesday",
          "wednesday",
          "thursday",
          "friday",
          "saturday",
          "sunday",
        ],
      },
      workload: {
        type: String,
        enum: ["light", "normal", "heavy", "overtime"],
      },
      location: String, // office, home, etc.
      weather: String,
      mood: {
        type: String,
        enum: ["positive", "neutral", "negative", "stressed", "focused"],
      },
    },

    // Processing metadata
    processed: {
      type: Boolean,
      default: false,
    },
    sentToModel: {
      type: Boolean,
      default: false,
    },
    modelProcessedAt: Date,
    processingTime: Number, // milliseconds
    dataQuality: {
      completeness: { type: Number, min: 0, max: 1 },
      accuracy: { type: Number, min: 0, max: 1 },
      reliability: { type: Number, min: 0, max: 1 },
    },

    // ML Model Results (when available)
    mlResults: {
      predictedItsScore: Number,
      anomalyScore: Number,
      zeroDayBoost: Number,
      zeroDayResult: Schema.Types.Mixed,
      dnaBoost: Number,
      dnaResult: Schema.Types.Mixed,
      headPoseBoost: Schema.Types.Mixed,
      headPoseData: Schema.Types.Mixed,
      browserExfilBoost: Number,
      browserExfilData: Schema.Types.Mixed,
      riskFactors: [String],
      confidence: Number,
      recommendations: [String],
    },

    // Evidence metadata (redacted thumbnails only)
    snapshot: {
      present: { type: Boolean, default: false },
      artifact_id: String,
    },
    ocr: {
      keywords: [
        {
          word: String,
          count: Number,
          confidence: Number,
          _id: false,
        },
      ],
      triggered_by: String,
      ran: { type: Boolean, default: false },
    },
    rule_signals: [
      {
        code: String,
        severity: String,
        details: Schema.Types.Mixed,
        _id: false,
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Comprehensive indexing for efficient queries
fullTrackingParametersSchema.index({ employeeId: 1, timestamp: -1 });
fullTrackingParametersSchema.index({ sessionId: 1 });
fullTrackingParametersSchema.index({ "itsScore.value": -1 });
fullTrackingParametersSchema.index({ "itsScore.riskLevel": 1 });
fullTrackingParametersSchema.index({ processed: 1 });
fullTrackingParametersSchema.index({ sentToModel: 1 });
fullTrackingParametersSchema.index({ timestamp: -1 });

// TTL index for automatic cleanup (configurable retention period)
const retentionDays = parseInt(process.env.DATA_RETENTION_DAYS) || 90;
fullTrackingParametersSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: retentionDays * 24 * 60 * 60 }
);

// Virtual for risk level color coding
fullTrackingParametersSchema.virtual("riskColor").get(function () {
  const colors = {
    low: "#28a745", // green
    medium: "#ffc107", // yellow
    high: "#fd7e14", // orange
    critical: "#dc3545", // red
  };
  return colors[this.itsScore.riskLevel] || "#6c757d";
});

// Method to get summary statistics
fullTrackingParametersSchema.methods.getSummaryStats = function () {
  return {
    employeeId: this.employeeId,
    sessionId: this.sessionId,
    timestamp: this.timestamp,
    itsScore: this.itsScore.value,
    riskLevel: this.itsScore.riskLevel,
    confidence: this.itsScore.confidence,
    sessionDuration: this.sessionData?.duration || 0,
    typingSpeed: this.keystrokeDynamics?.typingSpeed || 0,
    mouseSpeed: this.mouseMovement?.speed || 0,
    fileOperations: this.fileSystemActivity?.fileOperations || 0,
    userPresent: this.cameraIntegration?.userPresent || false,
  };
};

// Method to extract safe parameters for employee view
fullTrackingParametersSchema.methods.extractSafeParameters = function () {
  return {
    typingSpeed: this.keystrokeDynamics?.typingSpeed || 0,
    mouseSpeed: this.mouseMovement?.speed || 0,
    typingRhythm: this.keystrokeDynamics?.rhythmVariance || 0,
    sessionDuration: this.sessionData?.duration || 0,
    appUsageTime:
      this.systemUsage?.applicationPatterns?.reduce(
        (total, app) => total + (app.timeSpent || 0),
        0
      ) || 0,
    breakFrequency: this.sessionData?.breakFrequency || 0,
    focusLevel: this.cameraIntegration?.attentionScore || 0.8,
  };
};

// Static method to get latest data for ML processing
fullTrackingParametersSchema.statics.getUnprocessedForModel = function (
  limit = 10
) {
  return this.find({ sentToModel: false }).sort({ timestamp: -1 }).limit(limit);
};

// Static method to get employee statistics
fullTrackingParametersSchema.statics.getEmployeeStats = function (
  employeeId,
  days = 30
) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  return this.aggregate([
    {
      $match: {
        employeeId: employeeId,
        timestamp: { $gte: startDate },
      },
    },
    {
      $group: {
        _id: null,
        avgItsScore: { $avg: "$itsScore.value" },
        maxItsScore: { $max: "$itsScore.value" },
        minItsScore: { $min: "$itsScore.value" },
        totalSessions: { $addToSet: "$sessionId" },
        avgTypingSpeed: { $avg: "$keystrokeDynamics.typingSpeed" },
        avgMouseSpeed: { $avg: "$mouseMovement.speed" },
        totalFileOperations: { $sum: "$fileSystemActivity.fileOperations" },
        totalScreenshots: { $sum: "$visualMonitoring.screenshotCount" },
      },
    },
    {
      $project: {
        _id: 0,
        avgItsScore: { $round: ["$avgItsScore", 3] },
        maxItsScore: { $round: ["$maxItsScore", 3] },
        minItsScore: { $round: ["$minItsScore", 3] },
        totalSessions: { $size: "$totalSessions" },
        avgTypingSpeed: { $round: ["$avgTypingSpeed", 1] },
        avgMouseSpeed: { $round: ["$avgMouseSpeed", 1] },
        totalFileOperations: 1,
        totalScreenshots: 1,
      },
    },
  ]);
};

export default model("FullTrackingParameters", fullTrackingParametersSchema);
