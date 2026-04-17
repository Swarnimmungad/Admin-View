import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import ScreenshotProcessingRun from "../models/ScreenshotProcessingRun.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import Event from "../models/Event.js";
import AdminNotification from "../models/AdminNotification.js";
import AuditLog from "../models/AuditLog.js";
import OpenCvSignalService from "./OpenCvSignalService.js";

const PHONE_DETECTION_MIN_CONFIDENCE = 0.7;
const PHONE_DETECTION_WINDOW_MS = 3 * 60 * 1000;
const PHONE_DETECTION_MIN_OCCURRENCES = 3;
const PHONE_DETECTION_ALERT_COOLDOWN_MS = 2 * 60 * 1000;

const safeUnlink = (p) => {
  try {
    if (p && fs.existsSync(p)) {
      fs.unlinkSync(p);
      return new Date();
    }
  } catch {
    return null;
  }
  return null;
};

const hashFile = (filePath) => {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
};

const detectKeywords = (text, keywords) => {
  const hits = {};
  const lower = text.toLowerCase();
  keywords.forEach((w) => {
    const needle = w.toLowerCase();
    const count = lower.split(needle).length - 1;
    if (count > 0) {
      hits[needle] = { word: w, count, avgConfidence: 0.5 };
    }
  });
  return Object.values(hits);
};

class ScreenshotProcessor {
  constructor(configStore) {
    this.configStore = configStore;
    this.cvSignalService = new OpenCvSignalService();
    this.redactedDir = path.join(process.cwd(), "uploads", "redacted");
    if (!fs.existsSync(this.redactedDir)) {
      fs.mkdirSync(this.redactedDir, { recursive: true });
    }
  }

  async maybeCreateRepeatedPhoneAlert(run, cvSignals) {
    if (!run?.userId || !run?.sessionId) return;
    if ((run.frameType || "screen") !== "webcam") return;

    const phoneSignal = cvSignals?.phoneSignal;
    const phoneDetected =
      Boolean(cvSignals?.phoneLikeObject) || Boolean(phoneSignal?.phoneDetected);
    const confidence = Number(
      phoneSignal?.confidence ?? cvSignals?.confidence?.phoneLikeObject ?? 0
    );

    if (!phoneDetected || confidence < PHONE_DETECTION_MIN_CONFIDENCE) return;

    const windowStart = new Date(Date.now() - PHONE_DETECTION_WINDOW_MS);
    const recentDetections = await ScreenshotProcessingRun.find({
      userId: run.userId,
      sessionId: run.sessionId,
      frameType: "webcam",
      startedAt: { $gte: windowStart },
      "cvSignals.phoneSignal.phoneDetected": true,
      "cvSignals.phoneSignal.confidence": { $gte: PHONE_DETECTION_MIN_CONFIDENCE },
    })
      .sort({ startedAt: -1 })
      .limit(10)
      .lean();

    if (recentDetections.length < PHONE_DETECTION_MIN_OCCURRENCES) return;

    const cooldownStart = new Date(Date.now() - PHONE_DETECTION_ALERT_COOLDOWN_MS);
    const existingAlert = await AdminNotification.findOne({
      type: "screen_risk",
      employeeId: run.userId,
      createdAt: { $gte: cooldownStart },
      "data.code": "REPEATED_PHONE_DETECTION",
      "data.sessionId": run.sessionId,
    }).lean();

    if (existingAlert) return;

    const peakConfidence = recentDetections.reduce((max, item) => {
      const current = Number(item?.cvSignals?.phoneSignal?.confidence || 0);
      return Math.max(max, current);
    }, confidence);

    await AdminNotification.create({
      type: "screen_risk",
      employeeId: run.userId,
      priority: peakConfidence >= 0.9 ? "high" : "medium",
      data: {
        code: "REPEATED_PHONE_DETECTION",
        title: "Repeated phone detection during active session",
        summary: `Phone-like object detected ${recentDetections.length} times in the current session window.`,
        employeeId: run.userId,
        sessionId: run.sessionId,
        occurrenceCount: recentDetections.length,
        peakConfidence: Number(peakConfidence.toFixed(3)),
        latestConfidence: Number(confidence.toFixed(3)),
        detectionSource: phoneSignal?.detectionSource || cvSignals?.source || "unknown",
        timestamp: new Date().toISOString(),
      },
    });

    await AuditLog.create({
      type: "phone_detection_repeated",
      action: "phone_detection_repeated",
      actorId: "system",
      actorRole: "system",
      resourceType: "employee_session",
      resourceId: run.sessionId,
      reason: "Repeated phone-like object detected during active webcam monitoring.",
      payload: {
        employeeId: run.userId,
        sessionId: run.sessionId,
        occurrenceCount: recentDetections.length,
        peakConfidence: Number(peakConfidence.toFixed(3)),
        latestConfidence: Number(confidence.toFixed(3)),
        detectionSource: phoneSignal?.detectionSource || cvSignals?.source || "unknown",
        code: "REPEATED_PHONE_DETECTION",
      },
      prevHash: "",
      hash: `phone_detection_repeated_${run.userId}_${run.sessionId}_${Date.now()}`,
      at: new Date(),
    });
  }

  async process(runId) {
    const run = await ScreenshotProcessingRun.findById(runId);
    if (!run) return;

    const config = this.configStore?.get({
      orgId: run.orgId,
      userId: run.userId,
    });

    const resolution = config?.evidence?.thumbnail_resolution || "640x360";
    const [w, h] = resolution.split("x").map((n) => parseInt(n, 10));
    const keywords = config?.evidence?.ocr_triggers || [];
    const retentionDays = config?.privacy?.retention_days_thumbnails || 30;

    let ocrRan = false;
    let keywordHits = [];
    let outputPath = "";
    let width = w || 640;
    let height = h || 360;
    let bytes = 0;
    let cvSignals = null;

    try {
      const artifactId = `art_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      outputPath = path.join(this.redactedDir, `${artifactId}.webp`);

      const img = sharp(run.rawUploadPath);
      const meta = await img.metadata();
      width = w || meta.width || 640;
      height = h || meta.height || 360;

      // OCR attempt via tesseract.js if available (no raw text stored)
      try {
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("eng");
        const { data } = await worker.recognize(run.rawUploadPath);
        const text = data?.text || "";
        keywordHits = detectKeywords(text, keywords);
        ocrRan = true;
        await worker.terminate();
      } catch {
        ocrRan = false;
      }

      const textDensity = Math.min(
        1,
        (keywordHits || []).reduce((sum, hit) => sum + (hit.count || 0), 0) / 20
      );
      // Safe CV signals only (no biometrics/identity).
      cvSignals = await this.cvSignalService.analyzeFrame(run.rawUploadPath, {
        frameType: run.frameType || "screen",
        keywordHits,
        contextKey: `${run.userId}:${run.deviceId}`,
        textDensity,
        redactionApplied: true,
      });

      // Privacy-first redaction: blur entire image
      await img
        .resize({ width, height, fit: "cover" })
        .blur(16)
        .webp({ quality: 50 })
        .toFile(outputPath);

      bytes = fs.statSync(outputPath).size;
      const contentHashSha256 = hashFile(outputPath);
      const retentionDeleteAt = new Date(
        Date.now() + retentionDays * 24 * 60 * 60 * 1000
      );

      await EvidenceArtifact.create({
        orgId: run.orgId,
        artifactId,
        eventId: run.eventId,
        userId: run.userId,
        deviceId: run.deviceId,
        artifactType: "REDACTED_THUMBNAIL",
        storagePath: outputPath,
        width,
        height,
        bytes,
        contentHashSha256,
        redactionVersion: "blur_v1",
        retentionDeleteAt,
        keywords: keywordHits,
      });

      await Event.updateOne(
        { event_id: run.eventId },
        {
          $setOnInsert: {
            event_id: run.eventId,
            org_id: run.orgId,
            user_id: run.userId,
            device_id: run.deviceId,
            ts: new Date(),
            event_type: `${run.frameType || "screen"}_analysis`,
            severity: "low",
          },
          $set: {
            "snapshot.present": true,
            "snapshot.artifact_id": artifactId,
            "snapshot.safe_signals": cvSignals || {},
          },
        },
        { upsert: true }
      );

      if (global.adminKafkaService) {
        try {
          const data = fs.readFileSync(outputPath).toString("base64");
          await global.adminKafkaService.publishActivity({
            type: "evidence_artifact",
            artifact: {
              artifactId,
              orgId: run.orgId,
              employeeId: run.userId,
              deviceId: run.deviceId,
              eventId: run.eventId,
              mimeType: "image/webp",
              sizeBytes: bytes,
              redacted: true,
              ocr: { keywords: keywordHits },
              data,
            },
            timestamp: new Date().toISOString(),
          });
        } catch {
          // ignore
        }
      }

      const rawDeletedAt = safeUnlink(run.rawUploadPath);
      run.status = "ok";
      run.finishedAt = new Date();
      run.rawDeletedAt = rawDeletedAt;
      run.ocrRan = ocrRan;
      run.keywords = keywordHits;
      run.cvSignals = cvSignals || undefined;
      await run.save();
      await this.maybeCreateRepeatedPhoneAlert(run, cvSignals);
    } catch (error) {
      const rawDeletedAt = safeUnlink(run.rawUploadPath);
      run.status = "error";
      run.finishedAt = new Date();
      run.rawDeletedAt = rawDeletedAt;
      run.ocrRan = ocrRan;
      run.keywords = keywordHits;
      run.cvSignals = cvSignals || undefined;
      run.errorMessage = error?.message || "processing failed";
      await run.save();
    }
  }
}

export default ScreenshotProcessor;
