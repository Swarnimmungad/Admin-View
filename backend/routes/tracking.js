import { Router } from "express";
import multer, { diskStorage } from "multer";
import { join, dirname } from "path";
import { existsSync, mkdirSync, unlinkSync, readFileSync } from "fs";
import employee from "../middleware/auth.js";
import { consentGuard } from "../middleware/consentGuard.js";
import { fileURLToPath } from "url";
import validation from "../middleware/validation.js";
import Session from "../models/Session.js";
import Event from "../models/Event.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import { evaluateDlpRules } from "../services/dlpRuleEngine.js";
import FullTrackingParameters from "../models/FullTrackingParameters.js";

const { validateTrackingData, validateFileUpload } = validation;
const { employeeAuth, rateLimiters } = employee;
const router = Router();

const mapSignalToTriggerType = (signalCode, severity) => {
  if (signalCode === "UPLOAD_TO_PERSONAL_DOMAIN") return "suspicious_upload";
  if (signalCode === "BULK_COPY_FILES" || signalCode === "BULK_COPY_MB") {
    return "bulk_copy";
  }
  if (signalCode === "ZIP_OR_COMPRESSION_SPIKE") return "zip_spike";
  if (signalCode === "REMOTE_TOOL_EXECUTION") return "remote_tool";
  if (severity === "critical") return "critical_rule";
  return null;
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Create separate directories for webcam and screen captures
const webcamUploadsDir = join(__dirname, "../uploads/webcam");
const screenUploadsDir = join(__dirname, "../uploads/screen-captures");

// Ensure both directories exist
if (!existsSync(webcamUploadsDir)) {
  mkdirSync(webcamUploadsDir, { recursive: true });
}

if (!existsSync(screenUploadsDir)) {
  mkdirSync(screenUploadsDir, { recursive: true });
}

// Configure multer for dynamic folder selection
const storage = diskStorage({
  destination: (req, file, cb) => {
    // Check if this is a screen capture or webcam photo
    const isScreenCapture =
      req.body.type === "screen_capture" ||
      file.originalname.startsWith("screen_");

    const uploadPath = isScreenCapture ? screenUploadsDir : webcamUploadsDir;
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const isScreenCapture =
      req.body.type === "screen_capture" ||
      file.originalname.startsWith("screen_");

    let filename;

    if (isScreenCapture) {
      // Screen capture naming: screen_EMP-ID_timestamp.jpg
      filename = `screen_${req.employee.employeeId}_${timestamp}.jpg`;
    } else {
      // Webcam naming: EMP-ID_timestamp_random.jpg (keep existing format)
      const randomString = Math.random().toString(36).substring(2, 8);
      filename = `${req.employee.employeeId}_${timestamp}_${randomString}.jpg`;
    }

    cb(null, filename);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed for screenshots"));
    }
  },
});

// Main tracking data submission endpoint (Called every 10 seconds)
router.post(
  "/submit",
  employeeAuth,
  consentGuard,
  rateLimiters.tracking,
  validateTrackingData,
  async (req, res) => {
    try {
      const startTime = Date.now();

      // Validate session if provided
      let session = null;
      const sessionId = req.body.sessionId || req.header("X-Session-ID");

      if (sessionId) {
        session = await Session.findOne({
          sessionId: sessionId,
          employeeId: req.employee.employeeId,
          status: "active",
        });

        if (!session || session.isExpired()) {
          return res.status(400).json({
            success: false,
            message: "Invalid or expired session. Please start a new session.",
            code: "INVALID_SESSION",
          });
        }
      }

      // Extract and validate behavioral data
      const trackingData = {
        sessionId:
          sessionId || `session_${req.employee.employeeId}_${Date.now()}`,
        timestamp: new Date(),

        // 1-7: Keystroke Dynamics
        keystrokeDynamics: {
          dwellTime:
            req.body.keystrokeDynamics?.dwellTime || Math.random() * 150 + 50,
          flightTime:
            req.body.keystrokeDynamics?.flightTime || Math.random() * 220 + 80,
          typingSpeed:
            req.body.keystrokeDynamics?.typingSpeed || Math.random() * 60 + 40,
          rhythmVariance:
            req.body.keystrokeDynamics?.rhythmVariance ||
            Math.random() * 30 + 10,
          interKeyLatency:
            req.body.keystrokeDynamics?.interKeyLatency ||
            Math.random() * 450 + 50,
          pressureDynamics:
            req.body.keystrokeDynamics?.pressureDynamics ||
            Math.random() * 50 + 25,
          accuracyRate:
            req.body.keystrokeDynamics?.accuracyRate ||
            Math.random() * 0.2 + 0.8,
        },

        // 6-11: Mouse Movement
        mouseMovement: {
          speed: req.body.mouseMovement?.speed || Math.random() * 300 + 100,
          clickPattern:
            req.body.mouseMovement?.clickPattern ||
            ["single", "double", "right"][Math.floor(Math.random() * 3)],
          scrollBehavior:
            req.body.mouseMovement?.scrollBehavior || Math.random() * 10 + 1,
          trajectoryPattern:
            req.body.mouseMovement?.trajectoryPattern ||
            ["straight", "curved", "erratic"][Math.floor(Math.random() * 3)],
          clickForce:
            req.body.mouseMovement?.clickForce || Math.random() * 50 + 25,
          hoverTime:
            req.body.mouseMovement?.hoverTime || Math.random() * 2000 + 500,
        },

        // 10-13: File System Activity (COLLECTED BUT HIDDEN FROM EMPLOYEE)
        fileSystemActivity: {
          accessFrequency:
            req.body.fileSystemActivity?.accessFrequency || Math.random() * 15,
          pathPatterns: req.body.fileSystemActivity?.pathPatterns || [
          ],
          lastSevenFiles: req.body.fileSystemActivity?.lastSevenFiles || [
            {
              filePath: `C:\\Users\\${req.employee.name.replace(
                " ",
                "."
              )}\\Documents\\work_file.docx`,
              fileName: "work_file.docx",
              accessTime: new Date(),
              operation: "open",
              fileSize: Math.floor(Math.random() * 1000000),
              fileType: "Document",
              riskLevel: "low",
              accessDuration: Math.floor(Math.random() * 300) + 60,
            },
          ],
          fileOperations:
            req.body.fileSystemActivity?.fileOperations || Math.random() * 10,
          downloadActivity: {
            downloadCount:
              req.body.fileSystemActivity?.downloadActivity?.downloadCount || 0,
            uploadCount:
              req.body.fileSystemActivity?.downloadActivity?.uploadCount || 0,
            totalDataTransferred:
              req.body.fileSystemActivity?.downloadActivity
                ?.totalDataTransferred || 0,
          },
        },

        // 14-16: External Device Activity (HIDDEN FROM EMPLOYEE)
        externalDeviceActivity: {
          usbConnections: req.body.externalDeviceActivity?.usbConnections || 0,
          usbDataVolume: req.body.externalDeviceActivity?.usbDataVolume || 0,
          networkTransfers:
            req.body.externalDeviceActivity?.networkTransfers ||
            Math.random() * 50,
          deviceTypes: req.body.externalDeviceActivity?.deviceTypes || [],
          suspiciousDevices:
            req.body.externalDeviceActivity?.suspiciousDevices || [],
        },

        // 17-19: Visual Monitoring (HIDDEN FROM EMPLOYEE)
        visualMonitoring: {
          screenshotCount:
            req.body.visualMonitoring?.screenshotCount ||
            Math.floor(Math.random() * 6) + 5,
          activeWindow:
            req.body.visualMonitoring?.activeWindow ||
            "Microsoft Word - Document1",
          contentRiskScore:
            req.body.visualMonitoring?.contentRiskScore || Math.random() * 0.3,
          screenshots: req.body.visualMonitoring?.screenshots || [],
          applicationUsage: req.body.visualMonitoring?.applicationUsage || [
            {
              appName: "Microsoft Word",
              windowTitle: "Document1",
              focusTime: 300,
              category: "Office",
            },
            {
              appName: "Google Chrome",
              windowTitle: "Gmail",
              focusTime: 120,
              category: "Browser",
            },
          ],
        },

        // 20-21: Camera Integration
        cameraIntegration: {
          userPresent: req.body.cameraIntegration?.userPresent !== false,
          physicalBehaviorScore:
            req.body.cameraIntegration?.physicalBehaviorScore ||
            Math.random() * 0.3 + 0.7,
          faceDetected: req.body.cameraIntegration?.faceDetected !== false,
          attentionScore:
            req.body.cameraIntegration?.attentionScore ||
            Math.random() * 0.2 + 0.8,
          postureChanges:
            req.body.cameraIntegration?.postureChanges ||
            Math.floor(Math.random() * 5),
          eyeMovement: {
            focusPoints: Math.floor(Math.random() * 10) + 5,
            screenTime: Math.random() * 0.2 + 0.8,
            blinkRate: Math.random() * 10 + 15,
          },
          riskIndicators: {
            multipleUsers:
              req.body.cameraIntegration?.riskIndicators?.multipleUsers ||
              false,
            phoneUsage:
              req.body.cameraIntegration?.riskIndicators?.phoneUsage || false,
            lookingAway:
              req.body.cameraIntegration?.riskIndicators?.lookingAway ||
              Math.random() * 0.1,
            suspiciousBehavior:
              req.body.cameraIntegration?.riskIndicators?.suspiciousBehavior ||
              false,
          },
        },

        // 22-23: Session & Time Analysis
        sessionData: {
          duration: req.body.sessionData?.duration || Math.random() * 240 + 60,
          breakFrequency:
            req.body.sessionData?.breakFrequency || Math.random() * 3 + 1,
          loginTime:
            req.body.sessionData?.loginTime || session?.startTime || new Date(),
          lastActivity: new Date(),
          idleTime: req.body.sessionData?.idleTime || Math.random() * 10,
          activeTime:
            req.body.sessionData?.activeTime || Math.random() * 240 + 60,
          peakActivityHours: req.body.sessionData?.peakActivityHours || [
            9, 10, 14, 15,
          ],
        },

        // 24-25: System Usage
        systemUsage: {
          applicationPatterns: req.body.systemUsage?.applicationPatterns || [
            {
              name: "Microsoft Word",
              timeSpent: 45,
              windowTitle: "Document1",
              category: "Office",
              productivityScore: 0.9,
            },
            {
              name: "Google Chrome",
              timeSpent: 30,
              windowTitle: "Work Research",
              category: "Browser",
              productivityScore: 0.7,
            },
            {
              name: "Microsoft Outlook",
              timeSpent: 15,
              windowTitle: "Inbox",
              category: "Email",
              productivityScore: 0.8,
            },
          ],
          copyPasteActivity:
            req.body.systemUsage?.copyPasteActivity || Math.random() * 20,
          shortcutUsage: {
            count: Math.floor(Math.random() * 50),
            types: ["Ctrl+C", "Ctrl+V", "Ctrl+S", "Alt+Tab"],
          },
          multitaskingLevel:
            req.body.systemUsage?.multitaskingLevel ||
            Math.floor(Math.random() * 5) + 2,
        },

        // Environmental Context
        context: {
          timeOfDay: getTimeOfDay(),
          dayOfWeek: new Date()
            .toLocaleDateString("en-us", {
              weekday: "long",
            })
            .toLowerCase(),
          workload: req.body.context?.workload || "normal",
          location: req.body.context?.location || "office",
          mood: req.body.context?.mood || "neutral",
        },
      };

      const config = global.configStore?.get({
        orgId: req.employee?.orgId,
        groupId: req.employee?.department,
        userId: req.employee?.employeeId,
      });

      const event = {
        event_id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        org_id: req.employee?.orgId || "default",
        user_id: req.employee.employeeId,
        device_id: req.body.deviceId || req.employee.deviceId || "unknown",
        ts: new Date(),
        event_type: "tracking_update",
        severity: "low",
        app_name: trackingData.visualMonitoring?.activeWindow || "unknown",
        window_title: trackingData.visualMonitoring?.activeWindow || "unknown",
        file_action: {
          op: "access",
          ext:
            trackingData.fileSystemActivity?.lastSevenFiles?.[0]?.fileType ||
            "unknown",
          size_mb:
            (trackingData.fileSystemActivity?.downloadActivity
              ?.totalDataTransferred || 0) /
            (1024 * 1024),
          path_hash: "hashed",
          count: trackingData.fileSystemActivity?.fileOperations || 0,
          compression_spike: trackingData.fileSystemActivity?.compressionSpike,
        },
        network: {
          dest_domain: trackingData.network?.destDomain,
          dest_ip: trackingData.network?.destIp,
          bytes_out: trackingData.network?.bytesOut || 0,
        },
        usb: {
          inserted:
            (trackingData.externalDeviceActivity?.usbConnections || 0) > 0,
          bytes_written: trackingData.externalDeviceActivity?.usbDataVolume || 0,
        },
        process: {
          name: trackingData.process?.name,
          cmdline_hash: trackingData.process?.cmdline_hash,
        },
        snapshot: {
          present: false,
        },
        ocr: {
          keywords: [],
          triggered_by: null,
          ran: false,
        },
        rule_signals: [],
      };

      const ruleSignals = evaluateDlpRules(event, config || {});
      event.rule_signals = ruleSignals;
      if (ruleSignals.length > 0) {
        const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };
        const max = ruleSignals.reduce(
          (acc, s) => Math.max(acc, severityRank[s.severity] || 1),
          1
        );
        const severityByRank = { 1: "low", 2: "medium", 3: "high", 4: "critical" };
        event.severity = severityByRank[max] || "low";
      }

      // Store event in employee DB
      await Event.create(event);

      const prioritizedSignal =
        ruleSignals.find((s) => s.severity === "critical") ||
        ruleSignals.find((s) => s.severity === "high") ||
        null;
      const evidenceTriggerType = prioritizedSignal
        ? mapSignalToTriggerType(prioritizedSignal.code, prioritizedSignal.severity)
        : null;

      // Process tracking data through TrackingService
      const result = await global.trackingService.processTrackingData(
        req.employee.employeeId,
        trackingData
      );

      // Update session statistics if session exists
      if (session) {
        session.stats.dataPointsCollected += 1;
        session.stats.totalKeystroke +=
          trackingData.keystrokeDynamics.typingSpeed || 0;
        session.stats.totalMouseClicks += 1;

        // Update ITS score stats
        const currentAvg = session.stats.averageITSScore;
        const count = session.stats.dataPointsCollected;
        session.stats.averageITSScore =
          count > 1
            ? (currentAvg * (count - 1) + result.itsScore) / count
            : result.itsScore;

        if (result.itsScore > session.stats.highestITSScore) {
          session.stats.highestITSScore = result.itsScore;
        }

        if (
          result.itsScore < session.stats.lowestITSScore ||
          session.stats.lowestITSScore === 0
        ) {
          session.stats.lowestITSScore = result.itsScore;
        }

        await session.updateHeartbeat();

        const highRiskCodes = ruleSignals
          .filter((s) => ["high", "critical"].includes(s.severity))
          .map((s) => s.code);
        session.evidenceSummary = {
          lastArtifactId: session.evidenceSummary?.lastArtifactId || null,
          lastAnalyzedAt: session.evidenceSummary?.lastAnalyzedAt || null,
          lastRuleCodes: highRiskCodes,
        };
        await session.save();
      }

      // Emit real-time update to employee (safe data only)
      const io = req.app.get("io");
      io.to(`employee-${req.employee.employeeId}`).emit("tracking-processed", {
        status: "success",
        timestamp: new Date(),
        sessionId: trackingData.sessionId,
        message: "Data processed successfully",
      });

      // Send event to admin backend via Kafka
      try {
        await global.adminKafkaService.publishActivity({
          type: "event",
          event,
          itsScore: result.itsScore,
          riskLevel: result.riskLevel,
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        // ignore Kafka errors to avoid blocking
      }

      // Update employee last activity
      req.employee.lastActivity = new Date();
      await req.employee.save();

      const processingTime = Date.now() - startTime;

      // Return success response (no sensitive data)
      res.json({
        success: true,
        message: "Tracking data processed successfully",
        sessionId: trackingData.sessionId,
        eventId: event.event_id,
        evidenceTrigger: evidenceTriggerType
          ? {
              eventId: event.event_id,
              triggerType: evidenceTriggerType,
              severity: prioritizedSignal?.severity || event.severity,
            }
          : null,
        timestamp: new Date(),
        processingTime: `${processingTime}ms`,
        nextSubmissionIn: "10 seconds",
      });
    } catch (error) {
      console.error("Error processing tracking data:", error);
      const message = error?.message || "Error processing tracking data";
      const isMlUnavailable =
        message.includes("ML model response timeout") ||
        message.includes("Invalid ML response") ||
        message.includes("ML model response missing ITS score");

      if (isMlUnavailable) {
        return res.status(503).json({
          success: false,
          message: "ML scoring service unavailable. Please try again shortly.",
          code: "ML_MODEL_UNAVAILABLE",
          timestamp: new Date(),
        });
      }

      res.status(500).json({
        success: false,
        message: "Error processing tracking data",
        code: "TRACKING_ERROR",
        timestamp: new Date(),
      });
    }
  }
);

// Screenshot upload endpoint - UPDATED FOR SEPARATE FOLDERS
router.post(
  "/screenshot",
  employeeAuth,
  upload.single("screenshot"),
  validateFileUpload,
  async (req, res) => {
    return res.status(410).json({
      success: false,
      message: "Deprecated. Use /api/artifacts/capture for event-triggered uploads.",
      code: "ENDPOINT_DEPRECATED",
    });
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No screenshot file provided",
        });
      }

      const { sessionId, type } = req.body;
      const isScreenCapture =
        type === "screen_capture" ||
        req.file.originalname.startsWith("screen_");

      if (!isScreenCapture) {
        if (existsSync(req.file.path)) {
          unlinkSync(req.file.path);
        }
        return res.status(400).json({
          success: false,
          message:
            "Only event-triggered screen captures are supported in privacy-first mode",
          code: "SCREEN_CAPTURE_ONLY",
        });
      }


      const screenshotData = {
        employeeId: req.employee.employeeId,
        sessionId:
          sessionId || `session_${req.employee.employeeId}_${Date.now()}`,
        filePath: req.file.path,
        fileName: req.file.filename,
        fileSize: req.file.size,
        type: isScreenCapture ? "screen_capture" : "webcam",
        activeWindow: req.body.activeWindow || "Unknown Application",
        screenActivity: req.body.screenActivity || "general_work",
        timestamp: new Date(),
        metadata: {
          userAgent: req.get("User-Agent"),
          ipAddress: req.ip,
          uploadMethod: "direct",
        },
      };

      const config = global.configStore?.get({
        orgId: req.employee?.orgId,
        groupId: req.employee?.department,
        userId: req.employee?.employeeId,
      });

      const triggerCode = req.body.triggerCode;
      if (config?.evidence?.event_triggered_thumbnails) {
        if (!triggerCode) {
          if (existsSync(req.file.path)) {
            unlinkSync(req.file.path);
          }
          return res.status(403).json({
            success: false,
            message: "Screenshot requires trigger code",
            code: "EVIDENCE_TRIGGER_REQUIRED",
          });
        }
      }

      let sessionForEvidence = null;
      if (sessionId) {
        sessionForEvidence = await Session.findOne({
          sessionId,
          employeeId: req.employee.employeeId,
          status: "active",
        });
      }

      if (sessionForEvidence && config?.evidence?.event_triggered_thumbnails) {
        const allowedCodes = sessionForEvidence.evidenceSummary?.lastRuleCodes;
        if (!allowedCodes || !allowedCodes.includes(triggerCode)) {
          if (existsSync(req.file.path)) {
            unlinkSync(req.file.path);
          }
          return res.status(403).json({
            success: false,
            message: "Trigger code not allowed",
            code: "EVIDENCE_TRIGGER_INVALID",
          });
        }
      }

      // Redact thumbnail (no raw storage)
      let artifact = null;
      try {
        const maxPerIncident =
          config?.evidence?.thumbnail_max_per_incident || 5;
        if (req.body.eventId) {
          const existingCount = await EvidenceArtifact.countDocuments({
            eventId: req.body.eventId,
          });
          if (existingCount >= maxPerIncident) {
            if (existsSync(req.file.path)) {
              unlinkSync(req.file.path);
            }
            return res.status(429).json({
              success: false,
              message: "Thumbnail limit reached for this incident",
              code: "EVIDENCE_LIMIT_REACHED",
            });
          }
        }

        const resolution = config?.evidence?.thumbnail_resolution || "640x360";
        const { outPath, fileName } =
          await global.evidenceService.createRedactedThumbnail(
            req.file.path,
            resolution
          );

        const artifactId = `art_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)}`;

        artifact = await EvidenceArtifact.create({
          artifactId,
          employeeId: req.employee.employeeId,
          sessionId: sessionId || screenshotData.sessionId,
          eventId: req.body.eventId,
          fileName,
          storagePath: outPath,
          mimeType: "image/jpeg",
          sizeBytes: req.file.size,
          redacted: true,
          ocr: {
            keywords: req.body.ocrKeywords || [],
            triggered_by: triggerCode || null,
          },
        });

        // Delete raw file
        if (existsSync(req.file.path)) {
          unlinkSync(req.file.path);
        }

        if (sessionForEvidence) {
          sessionForEvidence.evidenceSummary = {
            lastArtifactId: artifactId,
            lastAnalyzedAt: new Date(),
            lastRuleCodes: sessionForEvidence.evidenceSummary?.lastRuleCodes,
          };
          await sessionForEvidence.save();
        }

        const latestTracking = await FullTrackingParameters.findOne({
          employeeId: req.employee.employeeId,
          sessionId: sessionId || screenshotData.sessionId,
        }).sort({ timestamp: -1 });

        if (latestTracking) {
          latestTracking.snapshot = { present: true, artifact_id: artifactId };
          latestTracking.ocr = {
            keywords: req.body.ocrKeywords || [],
            triggered_by: triggerCode || null,
            ran: false,
          };
          latestTracking.rule_signals = latestTracking.rule_signals || [];
          await latestTracking.save();
        }

        // Send evidence to admin backend via Kafka
        const redactedBuffer = readFileSync(outPath);
        await global.adminKafkaService.publishActivity({
          type: "evidence_artifact",
          artifact: {
            artifactId,
            employeeId: req.employee.employeeId,
            sessionId: sessionId || screenshotData.sessionId,
            eventId: req.body.eventId,
            fileName,
            mimeType: "image/jpeg",
            sizeBytes: redactedBuffer.length,
            redacted: true,
            ocr: {
              keywords: req.body.ocrKeywords || [],
              triggered_by: triggerCode || null,
            },
            data: redactedBuffer.toString("base64"),
          },
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        if (existsSync(req.file.path)) {
          unlinkSync(req.file.path);
        }
        artifact = null;
      }

      // Update session with redacted thumbnail metadata (no raw file paths)
      if (sessionId) {
        await Session.findOneAndUpdate(
          { sessionId, employeeId: req.employee.employeeId, status: "active" },
          {
            $inc: { "stats.totalScreenshots": 1 },
            $push: {
              screenshots: {
                artifactId: artifact?.artifactId || null,
                type: "screen_capture",
                redacted: true,
                capturedAt: new Date(),
                activeWindow: req.body.activeWindow,
              },
            },
            lastActivity: new Date(),
          }
        );
      }


      res.json({
        success: true,
        message: `${
          isScreenCapture ? "Screen capture" : "Webcam photo"
        } uploaded successfully`,
        screenshotId: `scr_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 6)}`,
        fileName: req.file.filename,
        fileSize: req.file.size,
        type: isScreenCapture ? "screen_capture" : "webcam",
        folder: isScreenCapture ? "screen-captures" : "webcam",
        artifactId: artifact?.artifactId || null,
        timestamp: new Date(),
      });
    } catch (error) {
      console.error("Error uploading screenshot:", error);

      // Clean up file if it was uploaded but processing failed
      if (req.file && existsSync(req.file.path)) {
        unlinkSync(req.file.path);
      }

      res.status(500).json({
        success: false,
        message: "Screenshot upload failed",
        code: "UPLOAD_ERROR",
      });
    }
  }
);

// Add endpoint to get screenshots by type
router.get("/screenshots/:type", employeeAuth, async (req, res) => {
  try {
    const { type } = req.params; // 'webcam' or 'screen'
    const { sessionId } = req.query;

    let query = { employeeId: req.employee.employeeId };
    if (sessionId) {
      query.sessionId = sessionId;
    }

    const sessions = await Session.find(query)
      .select("screenshots")
      .sort({ startTime: -1 });

    const screenshots = sessions.reduce((acc, session) => {
      const typeScreenshots = session.screenshots.filter((s) =>
        type === "screen" ? s.type === "screen_capture" : s.type === "webcam"
      );
      return acc.concat(typeScreenshots);
    }, []);

    res.json({
      success: true,
      screenshots,
      count: screenshots.length,
      type: type,
    });
  } catch (error) {
    console.error(`Error fetching ${req.params.type} screenshots:`, error);
    res.status(500).json({
      success: false,
      message: `Failed to fetch ${req.params.type} screenshots`,
    });
  }
});

// Start new monitoring session
router.post("/session/start", employeeAuth, consentGuard, async (req, res) => {
  try {
    const sessionId = `session_${req.employee.employeeId}_${Date.now()}`;

    // End any existing active sessions
    await Session.updateMany(
      {
        employeeId: req.employee.employeeId,
        status: "active",
      },
      {
        status: "ended",
        endTime: new Date(),
      }
    );

    // Create new session
    const session = new Session({
      sessionId,
      employeeId: req.employee.employeeId,
      startTime: new Date(),
      deviceInfo: {
        userAgent: req.get("User-Agent"),
        ipAddress: req.ip,
        platform: req.body.platform || "web",
        screenResolution: req.body.screenResolution,
        browserInfo: req.body.browserInfo || {},
        operatingSystem: req.body.operatingSystem,
        deviceId: req.body.deviceId,
      },
      location: {
        timezone: req.body.timezone || "UTC",
        country: req.body.country,
        region: req.body.region,
        city: req.body.city,
      },
      monitoringConfig: {
        ...req.employee.monitoringSettings,
        privacyMode: req.employee.monitoringSettings?.privacyMode || false,
      },
      network: {
        connectionType: req.body.network?.connectionType || "unknown",
        networkName: req.body.network?.networkName,
        isVPN: req.body.network?.isVPN || false,
      },
    });

    await session.save();

    // Add session start event
    await session.addEvent("session_start", "Monitoring session started", {
      deviceInfo: session.deviceInfo,
      monitoringConfig: session.monitoringConfig,
    });

    // Update employee statistics
    req.employee.statistics.totalSessions += 1;
    req.employee.lastActivity = new Date();
    await req.employee.save();


    res.json({
      success: true,
      sessionId,
      monitoringConfig: session.monitoringConfig,
      message: "Monitoring session started successfully",
      startTime: session.startTime,
      instructions: {
        dataSubmissionInterval: "10 seconds",
        screenshotInterval: `${session.monitoringConfig.screenshotInterval} seconds`,
        heartbeatInterval: "30 seconds",
      },
    });
  } catch (error) {
    console.error("Error starting session:", error);
    res.status(500).json({
      success: false,
      message: "Failed to start monitoring session",
      code: "SESSION_START_ERROR",
    });
  }
});

// End monitoring session
router.post("/session/end", employeeAuth, async (req, res) => {
  try {
    const { sessionId, reason } = req.body;

    const session = await Session.findOneAndUpdate(
      {
        sessionId,
        employeeId: req.employee.employeeId,
        status: "active",
      },
      {
        status: "ended",
        endTime: new Date(),
      },
      { new: true }
    );

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Active session not found",
        code: "SESSION_NOT_FOUND",
      });
    }

    // Add session end event
    await session.addEvent("session_end", reason || "Session ended by user", {
      duration: session.duration,
      stats: session.stats,
    });

    // Update employee statistics
    const sessionDurationHours = session.duration / 60;
    const currentAvgDuration = req.employee.statistics.averageSessionDuration;
    const totalSessions = req.employee.statistics.totalSessions;

    req.employee.statistics.averageSessionDuration =
      totalSessions > 1
        ? (currentAvgDuration * (totalSessions - 1) + sessionDurationHours) /
          totalSessions
        : sessionDurationHours;

    req.employee.lastActivity = new Date();
    await req.employee.save();

    res.json({
      success: true,
      message: "Monitoring session ended successfully",
      session: {
        sessionId: session.sessionId,
        duration: session.duration,
        durationHours: session.durationHours,
        startTime: session.startTime,
        endTime: session.endTime,
        dataPointsCollected: session.stats.dataPointsCollected,
        averageITSScore: session.stats.averageITSScore,
      },
    });
  } catch (error) {
    console.error("Error ending session:", error);
    res.status(500).json({
      success: false,
      message: "Failed to end session",
      code: "SESSION_END_ERROR",
    });
  }
});

// Heartbeat endpoint (keepalive)
router.post("/heartbeat", employeeAuth, async (req, res) => {
  try {
    const { sessionId, status } = req.body;

    // Update session heartbeat if provided
    if (sessionId) {
      const session = await Session.findOne({
        sessionId,
        employeeId: req.employee.employeeId,
        status: "active",
      });

      if (session) {
        await session.updateHeartbeat();

        // Update quality metrics based on heartbeat regularity
        const timeSinceLastHeartbeat =
          Date.now() - new Date(session.lastHeartbeat).getTime();
        if (timeSinceLastHeartbeat < 15000) {
          // Within 15 seconds
          session.quality.connectionStability = Math.min(
            session.quality.connectionStability + 0.01,
            1
          );
        } else {
          session.quality.connectionStability = Math.max(
            session.quality.connectionStability - 0.05,
            0
          );
        }

        await session.save();
      }
    }

    // Update employee last activity
    req.employee.lastActivity = new Date();
    await req.employee.save();

    res.json({
      success: true,
      timestamp: new Date(),
      status: req.employee.status,
      message: "Heartbeat received",
      nextHeartbeatIn: "30 seconds",
    });
  } catch (error) {
    console.error("Error updating heartbeat:", error);
    res.status(500).json({
      success: false,
      message: "Heartbeat update failed",
      code: "HEARTBEAT_ERROR",
    });
  }
});

// Pause/Resume session
router.post("/session/pause", employeeAuth, async (req, res) => {
  try {
    const { sessionId, reason } = req.body;

    const session = await Session.findOneAndUpdate(
      {
        sessionId,
        employeeId: req.employee.employeeId,
        status: "active",
      },
      { status: "paused" },
      { new: true }
    );

    if (!session) {
      return res.status(404).json({
        message: "Active session not found",
        code: "SESSION_NOT_FOUND",
      });
    }

    await session.addEvent("session_pause", reason || "Session paused by user");

    res.json({
      success: true,
      message: "Session paused successfully",
      sessionId: session.sessionId,
      pausedAt: new Date(),
    });
  } catch (error) {
    console.error("Error pausing session:", error);
    res.status(500).json({ message: "Failed to pause session" });
  }
});

router.post("/session/resume", employeeAuth, async (req, res) => {
  try {
    const { sessionId } = req.body;

    const session = await Session.findOneAndUpdate(
      {
        sessionId,
        employeeId: req.employee.employeeId,
        status: "paused",
      },
      {
        status: "active",
        lastHeartbeat: new Date(),
      },
      { new: true }
    );

    if (!session) {
      return res.status(404).json({
        message: "Paused session not found",
        code: "SESSION_NOT_FOUND",
      });
    }

    await session.addEvent("session_resume", "Session resumed by user");

    res.json({
      success: true,
      message: "Session resumed successfully",
      sessionId: session.sessionId,
      resumedAt: new Date(),
    });
  } catch (error) {
    console.error("Error resuming session:", error);
    res.status(500).json({ message: "Failed to resume session" });
  }
});

// Helper function to determine time of day
function getTimeOfDay() {
  const hour = new Date().getHours();
  if (hour < 6) return "night";
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  if (hour < 22) return "evening";
  return "night";
}

export default router;
