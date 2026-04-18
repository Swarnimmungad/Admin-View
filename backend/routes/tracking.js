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
import WorkflowEvent from "../models/WorkflowEvent.js";
import AdminNotification from "../models/AdminNotification.js";
import ConsentService from "../services/ConsentService.js";
import { computeHeadPoseBoost } from "../services/headPoseBoostService.js";
import { normalizeApplicationPatterns } from "../utils/trackingPayload.js";
import { securityLog } from "../utils/securityLogger.js";
import { KafkaProducer } from "../services/KafkaIngestService.js";
import {
  getVisibleParameterKeys,
  filterBehaviorMetrics,
} from "../services/visibleParamsService.js";

const { validateTrackingData, validateFileUpload } = validation;
const { employeeAuth, rateLimiters } = employee;
const router = Router();
const STRESS_ALERT_THRESHOLD = Number(process.env.MOOD_STRESS_ALERT_THRESHOLD || 0.8);
const consentService = new ConsentService();

const updateEmployeePresence = async (employeeDoc, updates = {}) => {
  const now = new Date();
  Object.assign(employeeDoc, {
    lastActivity: now,
    lastSeen: now,
    ...updates,
  });
  await employeeDoc.save();
};

const clearEmployeePresence = async (employeeDoc, updates = {}) => {
  const now = new Date();
  Object.assign(employeeDoc, {
    isOnline: false,
    currentSessionId: null,
    sessionEndedAt: now,
    ...updates,
  });
  await employeeDoc.save();
};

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

const REQUIRED_FEATURES = [
  "keystrokes_per_min",
  "typing_speed_wpm",
  "backspace_ratio",
  "special_key_rate",
  "paste_event_count",
  "app_switch_freq",
  "terminal_open_flag",
  "usb_insert_events",
  "clipboard_copy_count",
  "browser_tab_changes",
  "idle_time_ratio",
  "after_hours_login",
  "session_duration_min",
  "login_frequency",
  "weekend_flag",
  "screen_risk_score",
  "mood_stress_score",
  "screen_share_flag",
  "window_focus_time",
  "screenshot_event_count",
];

const isAfterHours = (value) => {
  const date = value ? new Date(value) : new Date();
  const hour = date.getHours();
  return hour < 7 || hour >= 19 ? 1 : 0;
};

const isWeekend = (value) => {
  const date = value ? new Date(value) : new Date();
  const day = date.getDay();
  return day === 0 || day === 6 ? 1 : 0;
};

const normalizeMetricsPayload = (req, trackingData) => {
  const providedMetrics =
    req.body?.metrics && typeof req.body.metrics === "object" ? req.body.metrics : null;
  if (providedMetrics) {
    const metrics = Object.fromEntries(
      REQUIRED_FEATURES.map((feature) => [
        feature,
        Number(providedMetrics[feature] ?? 0),
      ]),
    );
    return { metrics, missing: REQUIRED_FEATURES.filter((feature) => !(feature in providedMetrics)) };
  }

  const activeMs = Number(trackingData.behavior?.activeMs || trackingData.sessionData?.activeTime || 0);
  const idleMs = Number(trackingData.behavior?.idleMs || trackingData.sessionData?.idleTime || 0);
  const totalMs = Math.max(1, activeMs + idleMs);
  const loginTime = trackingData.sessionData?.loginTime || new Date();
  const activeWindow = String(trackingData.visualMonitoring?.activeWindow || "");
  const copyPaste = Number(trackingData.systemUsage?.copyPasteActivity || 0);
  const appsUsed = Number(
    trackingData.behavior?.appsUsed ||
      trackingData.systemUsage?.applicationPatterns?.length ||
      0,
  );

  return {
    metrics: {
      keystrokes_per_min: Number(
        trackingData.behavior?.keystrokes || trackingData.keystrokeDynamics?.typingSpeed || 0,
      ),
      typing_speed_wpm: Number(
        trackingData.behavior?.typingSpeed || trackingData.keystrokeDynamics?.typingSpeed || 0,
      ),
      backspace_ratio: Number(trackingData.keystrokeDynamics?.backspaceRatio || 0),
      special_key_rate: Number(trackingData.keystrokeDynamics?.specialKeyRate || 0),
      paste_event_count: copyPaste,
      app_switch_freq: appsUsed,
      terminal_open_flag: /powershell|cmd|terminal|bash|wsl/i.test(activeWindow) ? 1 : 0,
      usb_insert_events: Number(trackingData.externalDeviceActivity?.usbConnections || 0),
      clipboard_copy_count: copyPaste,
      browser_tab_changes: Number(trackingData.behavior?.scrollCount || appsUsed || 0),
      idle_time_ratio: Number((idleMs / totalMs).toFixed(4)),
      after_hours_login: isAfterHours(loginTime),
      session_duration_min: Number(trackingData.sessionData?.duration || 0),
      login_frequency: Number(trackingData.sessionData?.loginFrequency || 1),
      weekend_flag: isWeekend(loginTime),
      screen_risk_score: Number(trackingData.visualMonitoring?.contentRiskScore || 0),
      mood_stress_score: Number(
        req.body.context?.moodStressScore ??
          req.body.mood_stress_score ??
          req.body.moodStressScore ??
          0.2,
      ),
      screen_share_flag: Number(req.body.capabilities?.screen_share_enabled ? 1 : 0),
      window_focus_time: Number(
        trackingData.behavior?.focusScore ?? req.body.cameraIntegration?.attentionScore ?? 0.85,
      ),
      screenshot_event_count: Number(trackingData.visualMonitoring?.screenshotCount || 0),
    },
    missing: [],
  };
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
      const num = (value, fallback = 0) =>
        typeof value === "number" && Number.isFinite(value) ? value : fallback;
      const bool = (value, fallback = false) =>
        typeof value === "boolean" ? value : fallback;
      const arr = (value) => (Array.isArray(value) ? value : []);
      const sanitizeClipboardMetadata = (value) => {
        if (!value || typeof value !== "object") return null;
        const hash = typeof value.hash === "string" ? value.hash.slice(0, 128) : "";
        const length = num(value.length, 0);
        const entropy = num(value.entropy, 0);
        const classification =
          typeof value.classification === "string"
            ? value.classification.slice(0, 32)
            : "normal";
        const redactedPreview =
          typeof value.redacted_preview === "string"
            ? value.redacted_preview.slice(0, 64)
            : "";
        return {
          hash,
          length,
          entropy,
          classification,
          redacted_preview: redactedPreview,
          eventType:
            typeof value.eventType === "string" ? value.eventType.slice(0, 16) : "paste",
        };
      };
      const sanitizeRecentFiles = (value) =>
        arr(value)
          .slice(-20)
          .map((item) => ({
            action: typeof item?.action === "string" ? item.action.slice(0, 16) : "open",
            filetype:
              typeof item?.filetype === "string"
                ? item.filetype.slice(0, 24)
                : "unknown",
            size_bucket:
              typeof item?.size_bucket === "string"
                ? item.size_bucket.slice(0, 24)
                : "unknown",
            timestamp: item?.timestamp ? new Date(item.timestamp) : new Date(),
          }));
      const visibleKeys = await getVisibleParameterKeys(
        req.employee.employeeId,
        req.employee.role
      );
      const isVisible = (key) => visibleKeys.includes(key);

      // Validate session if provided
      let session = null;
      const sessionId = req.body.sessionId || req.header("X-Session-ID");

      if (sessionId) {
        session = await Session.findOne({
          sessionId: sessionId,
          employeeId: req.employee.employeeId,
          status: "active",
        });

        // If a stale/expired session id is sent, continue with a fresh tracking context
        // instead of hard-failing, to avoid client-side retry loops.
        if (session?.isExpired?.()) {
          session = null;
        }
      }

      const effectiveSessionId =
        session?.sessionId ||
        `session_${req.employee.employeeId}_${Date.now()}`;
      const incomingBehavior = req.body.behavior || {};
      const derivedBehavior = {
        typingSpeed:
          incomingBehavior.typingSpeed ?? req.body.keystrokeDynamics?.typingSpeed,
        mouseSpeed: incomingBehavior.mouseSpeed ?? req.body.mouseMovement?.speed,
        keystrokes:
          incomingBehavior.keystrokes ?? incomingBehavior.keystrokesCount,
        clickCount: incomingBehavior.clickCount,
        scrollCount: incomingBehavior.scrollCount,
        copyPasteActivity:
          incomingBehavior.copyPasteActivity ?? req.body.systemUsage?.copyPasteActivity,
        activeWindowTitle:
          incomingBehavior.activeWindowTitle ?? req.body.visualMonitoring?.activeWindow,
        appsUsed:
          incomingBehavior.appsUsed ?? req.body.systemUsage?.applicationPatterns?.length,
        avgDwellTimeMs: incomingBehavior.avgDwellTimeMs,
        avgFlightTimeMs: incomingBehavior.avgFlightTimeMs,
        typingRhythmScore: incomingBehavior.typingRhythmScore,
        focusScore: incomingBehavior.focusScore,
        activeMs: incomingBehavior.activeMs,
        idleMs: incomingBehavior.idleMs,
        blurCount: incomingBehavior.blurCount,
        focusCount: incomingBehavior.focusCount,
        fileUploadCount: incomingBehavior.fileUploadCount,
        downloadCount: incomingBehavior.downloadCount,
        clipboardMetadata: sanitizeClipboardMetadata(
          incomingBehavior.clipboardMetadata
        ),
        recentFileEvents: sanitizeRecentFiles(incomingBehavior.recentFileEvents),
      };
      const filteredBehavior = filterBehaviorMetrics(derivedBehavior, visibleKeys);
      Object.keys(derivedBehavior).forEach((key) => {
        if (derivedBehavior[key] !== undefined && !isVisible(key)) {
          console.debug?.(`[tracking] ignored non-visible metric: ${key}`);
        }
      });

      // Extract and validate behavioral data
      const trackingData = {
        sessionId: effectiveSessionId,
        timestamp: new Date(),
        behavior: filteredBehavior,

        // 1-7: Keystroke Dynamics
        keystrokeDynamics: {
          dwellTime: num(req.body.keystrokeDynamics?.dwellTime),
          flightTime: num(req.body.keystrokeDynamics?.flightTime),
          typingSpeed: isVisible("typingSpeed")
            ? num(
                filteredBehavior.typingSpeed ??
                  req.body.keystrokeDynamics?.typingSpeed
              )
            : 0,
          rhythmVariance: num(req.body.keystrokeDynamics?.rhythmVariance),
          interKeyLatency: num(req.body.keystrokeDynamics?.interKeyLatency),
          pressureDynamics: num(req.body.keystrokeDynamics?.pressureDynamics),
          accuracyRate: num(req.body.keystrokeDynamics?.accuracyRate),
        },

        keystrokeDNA: {
          meanDigraphLatency: num(req.body.keystrokeDNA?.meanDigraphLatency),
          stdDigraphLatency: num(req.body.keystrokeDNA?.stdDigraphLatency),
          medianDigraphLatency: num(req.body.keystrokeDNA?.medianDigraphLatency),
          meanBurstLength: num(req.body.keystrokeDNA?.meanBurstLength),
          burstCount: num(req.body.keystrokeDNA?.burstCount),
          pauseFrequency: num(req.body.keystrokeDNA?.pauseFrequency),
          meanPauseDuration: num(req.body.keystrokeDNA?.meanPauseDuration),
          meanBackspaceInterval: num(req.body.keystrokeDNA?.meanBackspaceInterval),
        },

        // 6-11: Mouse Movement
        mouseMovement: {
          speed: isVisible("mouseSpeed")
            ? num(filteredBehavior.mouseSpeed ?? req.body.mouseMovement?.speed)
            : 0,
          clickPattern: req.body.mouseMovement?.clickPattern || "single",
          scrollBehavior: num(req.body.mouseMovement?.scrollBehavior),
          trajectoryPattern: req.body.mouseMovement?.trajectoryPattern || "straight",
          clickForce: num(req.body.mouseMovement?.clickForce),
          hoverTime: num(req.body.mouseMovement?.hoverTime),
        },

        // 10-13: File System Activity (COLLECTED BUT HIDDEN FROM EMPLOYEE)
        fileSystemActivity: {
          accessFrequency:
            num(req.body.fileSystemActivity?.accessFrequency),
          pathPatterns: arr(req.body.fileSystemActivity?.pathPatterns),
          lastSevenFiles: arr(req.body.fileSystemActivity?.lastSevenFiles),
          fileOperations: num(req.body.fileSystemActivity?.fileOperations),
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
            num(req.body.externalDeviceActivity?.networkTransfers),
          deviceTypes: arr(req.body.externalDeviceActivity?.deviceTypes),
          suspiciousDevices:
            arr(req.body.externalDeviceActivity?.suspiciousDevices),
        },

        // 17-19: Visual Monitoring (HIDDEN FROM EMPLOYEE)
        visualMonitoring: {
          screenshotCount:
            num(req.body.visualMonitoring?.screenshotCount),
          activeWindow:
            (isVisible("activeWindowTitle")
              ? filteredBehavior.activeWindowTitle
              : req.body.visualMonitoring?.activeWindow) ||
            "Unknown Application",
          contentRiskScore:
            num(req.body.visualMonitoring?.contentRiskScore),
          screenshots: arr(req.body.visualMonitoring?.screenshots),
          applicationUsage: arr(req.body.visualMonitoring?.applicationUsage),
        },

        // 20-21: Camera Integration
        cameraIntegration: {
          userPresent: bool(req.body.cameraIntegration?.userPresent),
          physicalBehaviorScore:
            num(req.body.cameraIntegration?.physicalBehaviorScore),
          faceDetected: bool(req.body.cameraIntegration?.faceDetected),
          attentionScore:
            num(req.body.cameraIntegration?.attentionScore),
          postureChanges:
            num(req.body.cameraIntegration?.postureChanges),
          eyeMovement: {
            focusPoints: num(req.body.cameraIntegration?.eyeMovement?.focusPoints),
            screenTime: num(req.body.cameraIntegration?.eyeMovement?.screenTime),
            blinkRate: num(req.body.cameraIntegration?.eyeMovement?.blinkRate),
          },
          riskIndicators: {
            multipleUsers:
              bool(req.body.cameraIntegration?.riskIndicators?.multipleUsers),
            phoneUsage:
              bool(req.body.cameraIntegration?.riskIndicators?.phoneUsage),
            lookingAway:
              num(req.body.cameraIntegration?.riskIndicators?.lookingAway),
            suspiciousBehavior:
              bool(req.body.cameraIntegration?.riskIndicators?.suspiciousBehavior),
          },
        },

        headPoseData: {
          headDown: bool(req.body.headPoseData?.headDown),
          eyesLookingDown: bool(req.body.headPoseData?.eyesLookingDown),
          pitchAngleDegrees: num(req.body.headPoseData?.pitchAngleDegrees),
          gazeScore: num(req.body.headPoseData?.gazeScore),
          postureLabel: req.body.headPoseData?.postureLabel || "NEUTRAL",
          sustainedHeadDownSeconds: num(req.body.headPoseData?.sustainedHeadDownSeconds),
        },

        // 22-23: Session & Time Analysis
        sessionData: {
          duration: num(req.body.sessionData?.duration),
          breakFrequency:
            num(req.body.sessionData?.breakFrequency),
          loginTime:
            req.body.sessionData?.loginTime || session?.startTime || new Date(),
          lastActivity: new Date(),
          idleTime: num(req.body.sessionData?.idleTime),
          activeTime:
            num(req.body.sessionData?.activeTime),
          peakActivityHours: arr(req.body.sessionData?.peakActivityHours),
        },

        // 24-25: System Usage
        systemUsage: {
          applicationPatterns: isVisible("appsUsed")
            ? normalizeApplicationPatterns(req.body.systemUsage?.applicationPatterns)
            : [],
          copyPasteActivity: isVisible("copyPasteActivity")
            ? num(
                filteredBehavior.copyPasteActivity ??
                  req.body.systemUsage?.copyPasteActivity
              )
            : 0,
          shortcutUsage: {
            count: num(req.body.systemUsage?.shortcutUsage?.count),
            types: arr(req.body.systemUsage?.shortcutUsage?.types),
          },
          multitaskingLevel:
            num(req.body.systemUsage?.multitaskingLevel),
        },

        browserExfilData: {
          suspiciousDomainDetected: bool(req.body.browserExfilData?.suspiciousDomainDetected),
          detectedDomains: arr(req.body.browserExfilData?.detectedDomains),
          uploadRateKbps: num(req.body.browserExfilData?.uploadRateKbps),
          exfilRisk: req.body.browserExfilData?.exfilRisk || "CLEAR",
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
          location: req.body.context?.location || "unknown",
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

      const { metrics, missing } = normalizeMetricsPayload(req, trackingData);
      if (missing.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Missing features: ${missing.join(", ")}`,
          code: "MISSING_FEATURES",
          timestamp: new Date(),
        });
      }

      const headBoostResult = computeHeadPoseBoost(trackingData.headPoseData, {
        keystrokesPerMinute: metrics.keystrokes_per_min,
        typingSpeedWpm: metrics.typing_speed_wpm,
      });

      const behavioralEvent = {
        eventId: event.event_id,
        employeeId: req.employee.employeeId,
        employeeName: req.employee.name,
        sessionId: effectiveSessionId,
        timestamp: new Date().toISOString(),
        metrics,
        keystrokeDNA: trackingData.keystrokeDNA,
        browserExfilData: trackingData.browserExfilData,
        headPoseData: trackingData.headPoseData,
        phoneBoost: Number(req.body.phoneBoost || 0),
        headPoseBoost: headBoostResult.totalBoost,
        headPoseBoostBreakdown: headBoostResult.breakdown,
        collusionBoost: Number(req.body.collusionBoost || 0),
        source: req.body.agentIp ? "desktop_agent" : "employee_web",
      };

      await KafkaProducer.publish("behavioral.events", behavioralEvent);

      // Update session heartbeat/basic counters without waiting for scoring
      if (session) {
        session.stats.dataPointsCollected += 1;
        session.stats.totalKeystroke +=
          trackingData.keystrokeDynamics.typingSpeed || 0;
        session.stats.totalMouseClicks += 1;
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
        status: "queued",
        timestamp: new Date(),
        sessionId: trackingData.sessionId,
        message: "Behavioral data queued for Kafka processing",
      });

      const hasRealData =
        metrics &&
        typeof metrics === "object" &&
        Object.keys(metrics).length >= 5;

      if (hasRealData) {
        await updateEmployeePresence(req.employee, {
          isOnline: true,
          currentSessionId: effectiveSessionId || trackingData.sessionId || null,
        });
      }

      const processingTime = Date.now() - startTime;

      // Return success response without waiting for ML scoring
      res.json({
        success: true,
        queued: true,
        message: "Behavioral data queued for processing",
        sessionId: trackingData.sessionId,
        eventId: behavioralEvent.eventId,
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
      const isPayloadValidation =
        error?.name === "ValidationError" ||
        message.includes("validation failed");

      if (isPayloadValidation) {
        return res.status(400).json({
          success: false,
          message: "Tracking payload has invalid format. Please refresh and try again.",
          code: "INVALID_TRACKING_PAYLOAD",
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
    const cameraAvailable = Boolean(req.body?.camera_available);
    const cameraDisabledReason =
      typeof req.body?.camera_disabled_reason === "string" &&
      req.body.camera_disabled_reason.trim()
        ? req.body.camera_disabled_reason.trim().slice(0, 64)
        : "not_initialized";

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
      cameraAvailability: {
        camera_available: cameraAvailable,
        camera_disabled_reason: cameraAvailable ? "" : cameraDisabledReason,
        lastUpdatedAt: new Date(),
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

    req.employee.statistics.totalSessions += 1;
    await updateEmployeePresence(req.employee, {
      isOnline: true,
      currentSessionId: sessionId,
      sessionStarted: session.startTime,
    });

    try {
      const consent = await consentService.getConsent({
        orgId: req.employee?.orgId || "default",
        userId: req.employee?.employeeId,
        deviceId:
          req.header("X-Device-Id") ||
          req.body?.deviceId ||
          req.employee?.deviceId,
      });
      const aiAnalysisAllowed = consentService.hasAiAnalysisConsent(consent);
      const guardModeStatusResponse = await fetch(
        `${process.env.ADMIN_BACKEND_URL || "http://localhost:5001"}/api/guard-mode/status`,
        {
          headers: {
            "X-Internal-Secret":
              process.env.GUARD_MODE_INTERNAL_SECRET ||
              process.env.AGENT_SECRET ||
              "adminview-agent-2026",
          },
        },
      );
      const guardModeStatus = guardModeStatusResponse.ok
        ? await guardModeStatusResponse.json()
        : null;
      if (
        aiAnalysisAllowed &&
        guardModeStatus?.config?.isCurrentlyActive &&
        global.workflowService
      ) {
        void global.workflowService.emit("admin/employee.session-started", {
          employeeId: req.employee.employeeId,
          employeeName: req.employee.name,
          sessionId,
          timestamp: new Date().toISOString(),
          itsScore: 0,
          geminiLabel: "PENDING",
        });
      }
    } catch (guardModeError) {
      console.warn("[GuardMode] session-start trigger skipped:", guardModeError.message);
    }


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
      camera: session.cameraAvailability,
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

router.post("/mood", employeeAuth, async (req, res) => {
  const deviceId =
    req.header("X-Device-Id") || req.body?.deviceId || req.employee?.deviceId;
  const consent = await consentService.getConsent({
    orgId: req.employee?.orgId || "default",
    userId: req.employee?.employeeId,
    deviceId,
  });
  if (!consentService.hasAiAnalysisConsent(consent)) {
    return res.status(202).json({
      success: true,
      skipped: true,
      reason: "AI analysis requires both screen-share and camera consent.",
    });
  }

  res.status(200).json({ success: true });

  setImmediate(async () => {
    try {
      const { employeeId, sessionId, moodSignal, timestamp } = req.body || {};
      if (!employeeId || !sessionId || !moodSignal) return;

      await WorkflowEvent.findOneAndUpdate(
        { employeeId, sessionId },
        {
          $set: { moodSignal, timestamp: timestamp || Date.now() },
          $setOnInsert: {
            employeeId,
            sessionId,
            detectedWorkflow: "mood_analysis",
            riskIndicators: [],
            confidenceScore: Number(moodSignal?.confidence || 0),
            frameDescription: "Mood signal captured from employee camera",
          },
        },
        { sort: { timestamp: -1 }, upsert: true }
      );

      await Session.findOneAndUpdate(
        { employeeId, sessionId },
        {
          $set: {
            "cameraAvailability.camera_available": true,
            "cameraAvailability.camera_disabled_reason": "",
            "cameraAvailability.lastUpdatedAt": new Date(),
          },
        }
      );

      if (
        moodSignal?.anomalyFlag === true ||
        Number(moodSignal?.stressIndicator || 0) >= STRESS_ALERT_THRESHOLD
      ) {
        await AdminNotification.create({
          type: "mood_anomaly",
          employeeId,
          data: { moodSignal, timestamp: timestamp || Date.now(), sessionId },
          priority: Number(moodSignal?.stressIndicator || 0) >= 0.9 ? "critical" : "high",
        });

        await securityLog({
          level: "WARN",
          category: "MOOD",
          employeeId,
          message: `Mood anomaly: ${moodSignal?.dominantEmotion}, stress=${Number(
            moodSignal?.stressIndicator || 0
          )}`,
          metadata: moodSignal,
        });

        if (global.workflowService) {
          void global.workflowService.emit("mood/anomaly.detected", {
            employeeId,
            sessionId,
            moodSignal,
            timestamp: timestamp || Date.now(),
          });
        }
      }
    } catch {
      // Silent by design.
    }
  });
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

    await clearEmployeePresence(req.employee);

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
