import mongoose from "mongoose";
import ThreatAnalytics from "../models/ThreatAnalytics.js";
import SystemAlert from "../models/SystemAlerts.js";

class DataSyncService {
  constructor() {
    this.employeeDB = null;
    this.employeeModels = {};
    this.setupEmployeeDBConnection();
  }

  // Connect to employee database to read tracking data
  async setupEmployeeDBConnection() {
    try {
      if (
        this.employeeDB &&
        this.employeeDB.readyState === 1 &&
        this.employeeModels.Employee &&
        this.employeeModels.FullTrackingParameters &&
        this.employeeModels.Session
      ) {
        return this.employeeDB;
      }

      const connectionString =
        process.env.EMPLOYEE_MONGODB_URI ||
        "mongodb://localhost:27017/adminview_employee";
      this.employeeDB = mongoose.createConnection(connectionString);

      // Wait for connection to be ready
      await new Promise((resolve, reject) => {
        this.employeeDB.on("connected", () => {
          resolve();
        });
        this.employeeDB.on("error", reject);
        setTimeout(() => reject(new Error("Connection timeout")), 10000);
      });

      // Register models with schemas
      this.registerEmployeeModels();
    } catch (error) {
      console.error("❌ Employee DB sync connection failed:", error);
      throw error;
    }
  }

  // Register employee database models with your exact schemas
  registerEmployeeModels() {
    try {
      if (!this.employeeDB) {
        throw new Error("Employee DB connection is not initialized");
      }

      const resolveModel = (name, schema) => {
        if (this.employeeDB.models[name]) {
          return this.employeeDB.models[name];
        }
        return this.employeeDB.model(name, schema);
      };

      if (
        this.employeeModels.Employee &&
        this.employeeModels.FullTrackingParameters &&
        this.employeeModels.Session
      ) {
        return this.employeeModels;
      }

      // Your exact Employee Schema
      const employeeSchema = new mongoose.Schema(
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
              set: (v) => Math.round(v * 1000) / 1000,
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
            screenshotFrequency: { type: Number, default: 10, min: 5, max: 60 },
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
            type: mongoose.Schema.Types.ObjectId,
            ref: "Workspace",
          },
          isActive: {
            type: Boolean,
            default: true,
          },
        },
        {
          timestamps: true,
          collection: "employees",
          toJSON: {
            transform: function (doc, ret) {
              delete ret.password;
              return ret;
            },
          },
        }
      );

      // Your exact FullTrackingParameters Schema
      const fullTrackingParametersSchema = new mongoose.Schema(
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

          // Keystroke Dynamics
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

          // Mouse Movement
          mouseMovement: {
            speed: {
              type: Number,
              min: 0,
              max: 2000,
              description: "Mouse movement speed (pixels/second)",
            },
            clickPattern: {
              type: String,
              enum: [
                "single",
                "double",
                "triple",
                "drag",
                "right",
                "irregular",
              ],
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

          // File System Activity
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
                accessDuration: Number,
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
              totalDataTransferred: { type: Number, default: 0 },
            },
          },

          // External Device Activity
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

          // Visual Monitoring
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
                focusTime: Number,
                category: String,
              },
            ],
          },

          // Camera Integration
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
              screenTime: Number,
              blinkRate: Number,
            },
            riskIndicators: {
              multipleUsers: { type: Boolean, default: false },
              phoneUsage: { type: Boolean, default: false },
              lookingAway: { type: Number, min: 0, max: 1 },
              suspiciousBehavior: { type: Boolean, default: false },
            },
          },

          // Session Data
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
            idleTime: { type: Number, default: 0 },
            activeTime: { type: Number, default: 0 },
            peakActivityHours: [Number],
          },

          // System Usage
          systemUsage: {
            applicationPatterns: [
              {
                name: String,
                timeSpent: Number,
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
              types: [String],
            },
            multitaskingLevel: {
              type: Number,
              min: 0,
              max: 10,
              description: "Number of concurrent applications",
            },
          },

          // Calculated ITS Score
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
              enum: ["improving", "stable", "declining", "volatile"],
            },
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
            location: String,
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
          processingTime: Number,
          dataQuality: {
            completeness: { type: Number, min: 0, max: 1 },
            accuracy: { type: Number, min: 0, max: 1 },
            reliability: { type: Number, min: 0, max: 1 },
          },

          // ML Model Results
          mlResults: {
            predictedItsScore: Number,
            anomalyScore: Number,
            riskFactors: [String],
            confidence: Number,
            recommendations: [String],
          },

          // Vision analysis results
          visionAnalysis: {
            faceCount: { type: Number, default: 0 },
            sameUser: { type: Boolean, default: false },
            matchScore: { type: Number, default: 0 },
            analyzedAt: Date,
            screenshotPath: String,
          },
        },
        {
          timestamps: true,
          collection: "fulltrackingparameters",
        }
      );

      // ENHANCED SESSION SCHEMA - INTEGRATED WITH YOUR COMPREHENSIVE VERSION
      const sessionSchema = new mongoose.Schema(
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
            enum: ["active", "paused", "ended", "terminated", "expired"],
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
              metadata: mongoose.Schema.Types.Mixed,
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

          // Vision analysis summary
          visionAnalysis: {
            lastFaceHistogram: [Number],
            lastFaceMatchScore: { type: Number, default: 0 },
            lastFaceSameUser: { type: Boolean, default: false },
            lastFaceCount: { type: Number, default: 0 },
            lastAnalyzedAt: Date,
          },
        },
        {
          timestamps: true,
          collection: "sessions",
        }
      );

      // Register models with the employee database connection (idempotent)
      this.employeeModels.Employee = resolveModel("Employee", employeeSchema);
      this.employeeModels.FullTrackingParameters = resolveModel(
        "FullTrackingParameters",
        fullTrackingParametersSchema
      );
      this.employeeModels.Session = resolveModel("Session", sessionSchema);

      return this.employeeModels;
    } catch (error) {
      console.error("❌ Failed to register employee models:", error);
      throw error;
    }
  }

  // ENHANCED SESSION MANAGEMENT METHODS FOR YOUR COMPREHENSIVE SCHEMA

  async createSession(sessionData) {
    try {
      const Session = this.employeeModels.Session;

      // Create comprehensive session with your enhanced schema
      const sessionPayload = {
        sessionId: sessionData.sessionId,
        employeeId: sessionData.employeeId,
        deviceInfo: {
          userAgent: sessionData.userAgent,
          ipAddress: sessionData.ipAddress,
          platform: sessionData.platform || "web",
          screenResolution: sessionData.screenResolution,
          browserInfo: sessionData.browserInfo || {},
          operatingSystem: sessionData.operatingSystem,
          deviceId: sessionData.deviceId,
        },
        location: sessionData.location || {},
        monitoringConfig: {
          screenshotInterval: sessionData.screenshotInterval || 10,
          cameraEnabled: sessionData.cameraEnabled !== false,
          keystrokeTracking: sessionData.keystrokeTracking !== false,
          mouseTracking: sessionData.mouseTracking !== false,
          fileTracking: sessionData.fileTracking !== false,
          privacyMode: sessionData.privacyMode || false,
        },
        network: sessionData.network || {},
        events: [
          {
            timestamp: new Date(),
            type: "session_start",
            description: "Session initiated",
            metadata: {
              initiatedBy: "employee",
              platform: sessionData.platform,
            },
          },
        ],
      };

      const newSession = new Session(sessionPayload);
      await newSession.save();

      // Update employee statistics
      await this.updateEmployeeSessionStats(sessionData.employeeId, "start");
      return newSession;
    } catch (error) {
      console.error("❌ Failed to create enhanced session:", error);
      throw error;
    }
  }

  async updateSessionActivity(sessionId, activityData) {
    try {
      const Session = this.employeeModels.Session;

      const updatePayload = {
        lastHeartbeat: new Date(),
        $inc: {
          "stats.totalKeystroke": activityData.keystrokeCount || 0,
          "stats.totalMouseClicks": activityData.mouseClickCount || 0,
          "stats.totalScreenshots": activityData.screenshotCount || 0,
          "stats.totalFileAccess": activityData.filesAccessed || 0,
          "stats.totalApplicationSwitches": activityData.appSwitches || 0,
          "stats.dataPointsCollected": activityData.dataPoints || 0,
          "stats.activeTime": activityData.activeMinutes || 0,
          "stats.idleTime": activityData.idleMinutes || 0,
        },
      };

      // Update ITS scores if provided
      if (activityData.itsScore !== undefined) {
        const currentSession = await Session.findOne({ sessionId });
        if (currentSession) {
          const currentAvg = currentSession.stats.averageITSScore || 0;
          const currentCount = currentSession.stats.dataPointsCollected || 1;
          const newAvg =
            (currentAvg * currentCount + activityData.itsScore) /
            (currentCount + 1);

          updatePayload["stats.averageITSScore"] = newAvg;
          updatePayload["stats.highestITSScore"] = Math.max(
            activityData.itsScore,
            currentSession.stats.highestITSScore || 0
          );
          updatePayload["stats.lowestITSScore"] =
            currentSession.stats.lowestITSScore === 0
              ? activityData.itsScore
              : Math.min(
                  activityData.itsScore,
                  currentSession.stats.lowestITSScore || 1
                );
        }
      }

      // Add activity event
      if (activityData.eventType) {
        updatePayload.$push = {
          events: {
            timestamp: new Date(),
            type: activityData.eventType,
            description: activityData.eventDescription || "Activity update",
            metadata: activityData.eventMetadata || {},
          },
        };
      }

      const updatedSession = await Session.findOneAndUpdate(
        { sessionId },
        updatePayload,
        { new: true }
      );

      return updatedSession;
    } catch (error) {
      console.error("❌ Failed to update session activity:", error);
      throw error;
    }
  }

  async endSession(sessionId, endReason = "normal") {
    try {
      const Session = this.employeeModels.Session;
      const endTime = new Date();

      const session = await Session.findOne({ sessionId });
      if (!session) {
        throw new Error(`Session ${sessionId} not found`);
      }

      // Calculate final duration
      const duration = Math.round((endTime - session.startTime) / (1000 * 60)); // minutes

      // Calculate final productivity score
      const totalActiveTime = session.stats.activeTime || 0;
      const totalIdleTime = session.stats.idleTime || 0;
      const productivityScore =
        totalActiveTime > 0
          ? totalActiveTime / (totalActiveTime + totalIdleTime)
          : 0.5;

      const updatedSession = await Session.findOneAndUpdate(
        { sessionId },
        {
          endTime,
          status: endReason === "normal" ? "ended" : "terminated",
          duration,
          "performance.productivityScore": productivityScore,
          $push: {
            events: {
              timestamp: endTime,
              type: "session_end",
              description: `Session ended: ${endReason}`,
              metadata: {
                reason: endReason,
                duration: duration,
                productivityScore: productivityScore,
                finalITSScore: session.stats.averageITSScore,
              },
            },
          },
        },
        { new: true }
      );

      // Update employee statistics
      await this.updateEmployeeSessionStats(
        session.employeeId,
        "end",
        duration
      );
      return updatedSession;
    } catch (error) {
      console.error("❌ Failed to end session:", error);
      throw error;
    }
  }

  async getActiveSessions() {
    try {
      const Session = this.employeeModels.Session;
      const Employee = this.employeeModels.Employee;

      // Find active sessions with employee details
      const activeSessions = await Session.aggregate([
        {
          $match: {
            status: "active",
            lastHeartbeat: {
              $gte: new Date(Date.now() - 15 * 60 * 1000), // Last 15 minutes
            },
          },
        },
        {
          $lookup: {
            from: "employees",
            localField: "employeeId",
            foreignField: "employeeId",
            as: "employee",
          },
        },
        {
          $unwind: "$employee",
        },
        {
          $project: {
            sessionId: 1,
            employeeId: 1,
            employeeName: "$employee.name",
            department: "$employee.department",
            startTime: 1,
            lastHeartbeat: 1,
            duration: {
              $round: {
                $divide: [
                  { $subtract: ["$lastHeartbeat", "$startTime"] },
                  60000,
                ],
              },
            },
            stats: 1,
            performance: 1,
            quality: 1,
            deviceInfo: 1,
            location: 1,
            network: 1,
            monitoringConfig: 1,
            events: { $slice: ["$events", -5] }, // Last 5 events
            status: 1,
          },
        },
        {
          $sort: { lastHeartbeat: -1 },
        },
      ]);
      return activeSessions;
    } catch (error) {
      console.error("❌ Failed to get active sessions:", error);
      throw error;
    }
  }

  async updateEmployeeSessionStats(employeeId, action, duration = 0) {
    try {
      const Employee = this.employeeModels.Employee;

      const updatePayload = {
        lastActivity: new Date(),
      };

      if (action === "start") {
        updatePayload.$inc = {
          "statistics.totalSessions": 1,
          "statistics.loginCount": 1,
        };
        updatePayload["statistics.lastLogin"] = new Date();
      } else if (action === "end" && duration > 0) {
        // Update average session duration
        const employee = await Employee.findOne({ employeeId });
        if (employee && employee.statistics) {
          const currentAvg = employee.statistics.averageSessionDuration || 0;
          const totalSessions = employee.statistics.totalSessions || 1;
          const newAvg =
            (currentAvg * (totalSessions - 1) + duration) / totalSessions;
          updatePayload["statistics.averageSessionDuration"] = newAvg;
        }
      }

      await Employee.findOneAndUpdate({ employeeId }, updatePayload);
    } catch (error) {
      console.error("❌ Failed to update employee session stats:", error);
    }
  }

  // YOUR EXISTING SYNC METHODS - KEEPING THE SAME LOGIC
  async syncThreatData(timeWindow = "hourly") {
    try {
      if (!this.employeeModels.FullTrackingParameters) {
        throw new Error(
          "Employee models not registered. Connection may have failed."
        );
      }

      const FullTrackingParameters = this.employeeModels.FullTrackingParameters;
      const Employee = this.employeeModels.Employee;

      // Define time window
      let windowStart, windowEnd;
      const now = new Date();

      switch (timeWindow) {
        case "hourly":
          windowStart = new Date(now.getTime() - 60 * 60 * 1000);
          break;
        case "daily":
          windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
          break;
        default:
          windowStart = new Date(now.getTime() - 60 * 60 * 1000);
      }
      windowEnd = now;
      // Get unique employees with tracking data in time window
      const employeesWithData = await FullTrackingParameters.distinct(
        "employeeId",
        {
          timestamp: { $gte: windowStart, $lte: windowEnd },
        }
      );
      if (employeesWithData.length === 0) {
        return;
      }

      for (const employeeId of employeesWithData) {
        await this.processEmployeeThreatAnalytics(
          employeeId,
          timeWindow,
          windowStart,
          windowEnd
        );
      }
    } catch (error) {
      console.error("❌ Threat data sync failed:", error);
      throw error;
    }
  }

  async processEmployeeThreatAnalytics(
    employeeId,
    timeWindow,
    windowStart,
    windowEnd
  ) {
    try {
      const FullTrackingParameters = this.employeeModels.FullTrackingParameters;
      const Employee = this.employeeModels.Employee;
      const employee = await Employee.findOne({ employeeId })
        .select("workspaceId name")
        .lean();

      const trackingData = await FullTrackingParameters.find({
        employeeId,
        timestamp: { $gte: windowStart, $lte: windowEnd },
      }).sort({ timestamp: 1 });

      if (trackingData.length === 0) {
        return;
      }
      // Calculate threat metrics using the actual ITS scores
      const itsScores = trackingData
        .map((d) => d.itsScore?.value || 0)
        .filter((score) => score > 0);

      if (itsScores.length === 0) {
        return;
      }

      const threatMetrics = {
        averageITSScore:
          itsScores.reduce((a, b) => a + b, 0) / itsScores.length,
        maxITSScore: Math.max(...itsScores),
        totalAlerts: itsScores.filter((s) => s >= 0.7).length,
        highRiskSessions: trackingData.filter(
          (d) =>
            d.itsScore?.riskLevel === "high" ||
            d.itsScore?.riskLevel === "critical"
        ).length,
        totalSessions: trackingData.length,
        dataPointsAnalyzed: trackingData.length,
      };

      const behavioralPatterns = this.analyzeBehavioralPatterns(trackingData);
      const topRiskFactors = this.extractTopRiskFactors(trackingData);
      const trendAnalysis = this.calculateTrendAnalysis(itsScores);

      const analyticsRecord = {
        employeeId,
        workspaceId: employee?.workspaceId || null,
        analysisWindow: timeWindow,
        windowStart,
        windowEnd,
        threatMetrics,
        behavioralPatterns,
        topRiskFactors,
        trendAnalysis,
        processedAt: new Date(),
        dataSource: "main-tracking-system",
      };

      await ThreatAnalytics.findOneAndUpdate(
        { employeeId, analysisWindow: timeWindow, windowStart },
        analyticsRecord,
        { upsert: true, new: true }
      );
      await this.generateAlertsFromAnalytics(employeeId, analyticsRecord);
    } catch (error) {
      console.error(`❌ Failed to process analytics for ${employeeId}:`, error);
    }
  }

  // Keep all your existing helper methods...
  analyzeBehavioralPatterns(trackingData) {
    return {
      typingAnomalies: 0,
      mouseAnomalies: 0,
      fileAccessAnomalies: 0,
      timePatternAnomalies: 0,
    };
  }

  extractTopRiskFactors(trackingData) {
    const riskFactors = {};

    trackingData.forEach((data) => {
      if (data.itsScore?.riskFactors) {
        data.itsScore.riskFactors.forEach((factor) => {
          if (!riskFactors[factor]) {
            riskFactors[factor] = { count: 0, totalImpact: 0 };
          }
          riskFactors[factor].count++;
          riskFactors[factor].totalImpact += data.itsScore.value || 0;
        });
      }
    });

    return Object.entries(riskFactors)
      .map(([factor, data]) => ({
        factor,
        frequency: data.count,
        averageImpact: data.totalImpact / data.count,
      }))
      .sort((a, b) => b.averageImpact - a.averageImpact)
      .slice(0, 5);
  }

  calculateTrendAnalysis(itsScores) {
    if (itsScores.length < 2) {
      return { riskTrend: "stable", confidenceLevel: 0 };
    }

    const firstHalf = itsScores.slice(0, Math.floor(itsScores.length / 2));
    const secondHalf = itsScores.slice(Math.floor(itsScores.length / 2));

    const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;

    const difference = secondAvg - firstAvg;
    const threshold = 0.1;

    let riskTrend;
    if (Math.abs(difference) < threshold) {
      riskTrend = "stable";
    } else if (difference > 0) {
      riskTrend = "increasing";
    } else {
      riskTrend = "decreasing";
    }

    return {
      riskTrend,
      confidenceLevel: Math.min(Math.abs(difference) * 2, 1),
    };
  }

  async generateAlertsFromAnalytics(employeeId, analytics) {
    const Employee = this.employeeModels.Employee;
    const employee = await Employee.findOne({ employeeId })
      .select("workspaceId name department")
      .lean();
    const alerts = [];

    if (analytics.threatMetrics.averageITSScore >= 0.05) {
      alerts.push({
        alertId: `high-its-${employeeId}-${Date.now()}`,
        severity:
          analytics.threatMetrics.averageITSScore >= 0.5
            ? "critical"
            : analytics.threatMetrics.averageITSScore >= 0.2
            ? "high"
            : "medium",
        category: "high-its-score",
        employeeId,
        workspaceId: employee?.workspaceId || null,
        employeeName: employee?.name || `Employee ${employeeId}`,
        department: employee?.department || undefined,
        title: "High Average ITS Score Detected",
        description: `Employee ${employeeId} has an average ITS score of ${analytics.threatMetrics.averageITSScore.toFixed(
          3
        )} over the last analysis window`,
        triggerData: {
          itsScore: analytics.threatMetrics.averageITSScore,
          riskFactors: analytics.topRiskFactors.map((rf) => rf.factor),
          confidence: 0.9,
        },
        detectedAt: new Date(),
        status: "new",
      });
    }

    if (
      analytics.trendAnalysis.riskTrend === "increasing" &&
      analytics.trendAnalysis.confidenceLevel > 0.7
    ) {
      alerts.push({
        alertId: `trend-inc-${employeeId}-${Date.now()}`,
        severity: "medium",
        category: "behavioral-anomaly",
        employeeId,
        workspaceId: employee?.workspaceId || null,
        employeeName: employee?.name || `Employee ${employeeId}`,
        department: employee?.department || undefined,
        title: "Increasing Risk Trend Detected",
        description: `Employee ${employeeId} shows an increasing risk trend with ${analytics.trendAnalysis.confidenceLevel.toFixed(
          2
        )} confidence`,
        triggerData: {
          confidence: analytics.trendAnalysis.confidenceLevel,
        },
        detectedAt: new Date(),
        status: "new",
      });
    }

    for (const alert of alerts) {
      try {
        await SystemAlert.create(alert);
      } catch (error) {
        if (error.code === 11000) {
        } else {
          console.error("Failed to create alert:", error);
        }
      }
    }

    return alerts.length;
  }
}

export default DataSyncService;
