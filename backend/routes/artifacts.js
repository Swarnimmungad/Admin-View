import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import employee from "../middleware/auth.js";
import ConsentService from "../services/ConsentService.js";
import ScreenshotProcessingRun from "../models/ScreenshotProcessingRun.js";
import Session from "../models/Session.js";
import ScreenshotProcessor from "../services/ScreenshotProcessor.js";
import { analyzeScreenFrame } from "../services/screenAnalysisAgent.js";
import {
  appendWorkflowContext,
  getWorkflowContext,
} from "../services/workflowContextManager.js";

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

const markEmployeePresenceFromScreenshot = async (employeeDoc, sessionId) => {
  const now = new Date();
  employeeDoc.lastActivity = now;
  employeeDoc.lastSeen = now;
  employeeDoc.isOnline = true;
  employeeDoc.currentSessionId = sessionId || employeeDoc.currentSessionId || null;
  await employeeDoc.save();
};

const enqueueFrame = async (req, res) => {
  const { eventId, triggerType, deviceId, captureType } = req.body;
  const normalizedCaptureType =
    captureType === "webcam" ? "webcam" : "screen";
  const sessionId = req.body?.sessionId || null;

  if (!req.file) {
    return res.status(400).json({ success: false, message: "No image" });
  }
  if (!eventId) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, message: "eventId required" });
  }
  if (!sessionId) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, message: "sessionId required" });
  }

  const activeSession = await Session.findOne({
    sessionId,
    employeeId: req.employee?.employeeId,
    status: "active",
  }).lean();

  if (!activeSession) {
    fs.unlinkSync(req.file.path);
    return res.status(403).json({
      success: false,
      code: "ACTIVE_SESSION_REQUIRED",
      message: "No active session found for this employee",
    });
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
  const screenshotsAllowed = consentService.hasScreenConsent(consent);
  const webcamAllowed = consentService.hasWebcamConsent(consent);
  const aiAnalysisAllowed = consentService.hasAiAnalysisConsent(consent);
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
    sessionId,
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

  await markEmployeePresenceFromScreenshot(req.employee, sessionId);

  setImmediate(async () => {
    try {
      if (!req.file?.path || !fs.existsSync(req.file.path)) return;
      const frameBase64 = fs.readFileSync(req.file.path).toString("base64");
      const employeeId = req.employee?.employeeId;
      const sessionId =
        req.body?.sessionId ||
        `${req.employee?.employeeId || "employee"}:${req.body?.deviceId || "device"}`;
      const recentContext = await getWorkflowContext(employeeId, sessionId);
      if (!aiAnalysisAllowed) return;
      const analysis = await analyzeScreenFrame(
        employeeId,
        sessionId,
        frameBase64,
        Number(req.body?.currentItsScore || req.body?.itsScore || 0),
        recentContext
      );
      if (!analysis) return;
      appendWorkflowContext(employeeId, sessionId, analysis.detectedWorkflow);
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
