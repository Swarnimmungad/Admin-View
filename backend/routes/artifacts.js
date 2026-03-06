import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import employee from "../middleware/auth.js";
import ConsentService from "../services/ConsentService.js";
import ScreenshotProcessingRun from "../models/ScreenshotProcessingRun.js";
import ScreenshotProcessor from "../services/ScreenshotProcessor.js";
import WorkflowEvent from "../models/WorkflowEvent.js";
import AdminNotification from "../models/AdminNotification.js";
import { analyzeScreenWithGemini } from "../services/geminiScreenAgent.js";
import {
  appendWorkflowContext,
  getWorkflowContext,
} from "../services/workflowContextManager.js";
import { securityLog } from "../utils/securityLogger.js";

const router = Router();
const { employeeAuth, rateLimiters } = employee;
const consentService = new ConsentService();

const tmpDir = path.join(process.cwd(), "uploads", "tmp");
if (!fs.existsSync(tmpDir)) {
  fs.mkdirSync(tmpDir, { recursive: true });
}

const upload = multer({
  dest: tmpDir,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files allowed"));
    }
  },
});

const enqueueFrame = async (req, res) => {
  const { eventId, triggerType, deviceId, captureType } = req.body;
  const normalizedCaptureType =
    captureType === "webcam" ? "webcam" : "screen";

  if (!req.file) {
    return res.status(400).json({ success: false, message: "No image" });
  }
  if (!eventId) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, message: "eventId required" });
  }

  const config = global.configStore?.get({
    orgId: req.employee?.orgId,
    groupId: req.employee?.department,
    userId: req.employee?.employeeId,
  });
  const allowed =
    config?.evidence?.allowed_triggers?.length > 0
      ? config.evidence.allowed_triggers
      : [
          "suspicious_upload",
          "bulk_copy",
          "zip_spike",
          "remote_tool",
          "critical_rule",
          "periodic_monitoring",
        ];
  const normalizedTrigger = triggerType || "critical_rule";
  if (!allowed.includes(normalizedTrigger)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, message: "Trigger not allowed" });
  }

  const consent = await consentService.getConsent({
    orgId: req.employee?.orgId || "default",
    userId: req.employee?.employeeId,
    deviceId,
  });
  const screenshotsAllowed = Boolean(consent?.scopes?.screenshots);
  const webcamAllowed = Boolean(consent?.scopes?.webcam);
  const scopeAllowed =
    normalizedCaptureType === "webcam" ? webcamAllowed : screenshotsAllowed;
  if (!consent?.consentEnabled || !scopeAllowed) {
    fs.unlinkSync(req.file.path);
    return res.status(403).json({ success: false, code: "CONSENT_REQUIRED" });
  }

  const run = await ScreenshotProcessingRun.create({
    orgId: req.employee?.orgId || "default",
    userId: req.employee?.employeeId,
    deviceId,
    eventId,
    triggerType: normalizedTrigger,
    frameType: normalizedCaptureType,
    rawUploadPath: req.file.path,
    startedAt: new Date(),
  });

  const processor = new ScreenshotProcessor(global.configStore);
  setImmediate(() => {
    processor.process(run._id);
  });

  setImmediate(async () => {
    try {
      if (!req.file?.path || !fs.existsSync(req.file.path)) return;
      const frameBase64 = fs.readFileSync(req.file.path).toString("base64");
      const employeeId = req.employee?.employeeId;
      const sessionId =
        req.body?.sessionId ||
        `${req.employee?.employeeId || "employee"}:${req.body?.deviceId || "device"}`;
      const recentContext = await getWorkflowContext(employeeId, sessionId);
      const analysis = await analyzeScreenWithGemini(
        frameBase64,
        req.file.mimetype || "image/jpeg",
        recentContext,
        req.employee?.position || req.employee?.role || ""
      );
      if (!analysis) return;

      await WorkflowEvent.create({
        employeeId,
        sessionId,
        timestamp: Date.now(),
        detectedWorkflow: analysis.detectedWorkflow,
        riskIndicators: analysis.riskIndicators,
        confidenceScore: Math.max(0, Math.min(1, Number(analysis.confidenceScore || 0))),
        frameDescription: analysis.frameDescription || "",
      });
      appendWorkflowContext(employeeId, sessionId, analysis.detectedWorkflow);

      const riskConfidenceThreshold = Number(process.env.ITS_THRESHOLD || 0.7);
      if (
        Array.isArray(analysis.riskIndicators) &&
        analysis.riskIndicators.length > 0 &&
        Number(analysis.confidenceScore || 0) >= riskConfidenceThreshold
      ) {
        await AdminNotification.create({
          type: "screen_risk",
          employeeId,
          data: {
            ...analysis,
            sessionId,
            eventId,
            triggerType: normalizedTrigger,
          },
          priority: Number(analysis.confidenceScore || 0) >= 0.9 ? "critical" : "high",
        });

        if (global.workflowService) {
          void global.workflowService.emit("screen/risk.detected", {
            employeeId,
            sessionId,
            eventId,
            ...analysis,
          });
        }

        await securityLog({
          level: "WARN",
          category: "SCREEN_ANALYSIS",
          employeeId,
          deviceId,
          message: `Screen risk detected: ${analysis.riskIndicators.join(", ")}`,
          metadata: {
            workflow: analysis.detectedWorkflow,
            confidence: analysis.confidenceScore,
          },
        });
      }
    } catch {
      // Silent fallback - never fail /api/analysis/frame response.
    }
  });

  return res.status(202).json({
    success: true,
    processingRunId: run._id,
    frameType: normalizedCaptureType,
  });
};


router.post(
  "/capture",
  employeeAuth,
  rateLimiters.tracking,
  upload.single("image"),
  async (req, res) => {
    try {
      return await enqueueFrame(req, res);
    } catch (error) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({ success: false, message: "Capture failed" });
    }
  }
);

router.post(
  "/frame",
  employeeAuth,
  rateLimiters.tracking,
  upload.single("image"),
  async (req, res) => {
    try {
      return await enqueueFrame(req, res);
    } catch (error) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(500).json({ success: false, message: "Frame analysis failed" });
    }
  }
);

export default router;
