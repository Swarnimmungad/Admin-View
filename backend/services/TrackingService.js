
import Session from "../models/Session.js";
import FullTrackingParameters from "../models/FullTrackingParameters.js";
import EmployeeVisibleParameters from "../models/EmployeeVisibleParameters.js";
import Employee from "../models/Employee.js";
import ItsScoreHistory from "../models/ItsScoreHistory.js";
import { adjustScoreForBaseline, updateEmployeeBaseline } from "./baselineLearner.js";
import { detectBehavioralDrift } from "./driftDetector.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";


class TrackingService {
  constructor() {
    this.scoreBuckets = new Map();
    this.emaAlpha = Number.parseFloat(process.env.ITS_EMA_ALPHA || "0.35");
    this.bucketMs = Number.parseInt(process.env.ITS_DEDUPE_BUCKET_MS || "30000", 10);
  }

  normalizeVisibleAppCategory(category) {
    const allowed = new Set([
      "Office",
      "Browser",
      "Communication",
      "Development",
      "Other",
    ]);

    if (!category || typeof category !== "string") return "Other";

    const normalized = category.trim().toLowerCase();
    if (normalized.includes("office")) return "Office";
    if (normalized.includes("browser") || normalized.includes("web"))
      return "Browser";
    if (
      normalized.includes("communication") ||
      normalized.includes("chat") ||
      normalized.includes("mail")
    )
      return "Communication";
    if (
      normalized.includes("development") ||
      normalized.includes("dev") ||
      normalized.includes("code")
    )
      return "Development";
    if (normalized.includes("productivity")) return "Office";
    if (
      normalized.includes("term") ||
      normalized.includes("shell") ||
      normalized.includes("powershell") ||
      normalized.includes("cmd")
    ) {
      return "Development";
    }

    for (const entry of allowed) {
      if (entry.toLowerCase() === normalized) return entry;
    }
    return "Other";
  }

  clampScore(score) {
    const num = Number(score);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(1, num));
  }

  smoothScore(employeeId, rawScore, previousScore) {
    const now = Date.now();
    const key = String(employeeId || "unknown");
    const currentBucket = Math.floor(now / Math.max(this.bucketMs, 1000));
    const existing = this.scoreBuckets.get(key);
    if (existing && existing.bucket === currentBucket) {
      return existing.score;
    }

    const alpha = Number.isFinite(this.emaAlpha) ? Math.min(1, Math.max(0.05, this.emaAlpha)) : 0.35;
    const base = Number.isFinite(previousScore) ? previousScore : rawScore;
    const smoothed = this.clampScore(alpha * rawScore + (1 - alpha) * base);

    this.scoreBuckets.set(key, { bucket: currentBucket, score: smoothed });
    return smoothed;
  }

  async updateEmployeeScoreWithRetry(employeeId, itsScore, riskFactors) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const employee = await Employee.findOne({ employeeId });
      if (!employee) return;
      try {
        employee.itsScore.current = itsScore;
        employee.addScoreToHistory(
          itsScore,
          (riskFactors || []).map((f) => ({ parameter: f }))
        );
        employee.updateRiskLevel();
        employee.lastActivity = new Date();
        await employee.save();
        return;
      } catch (error) {
        const isVersionConflict =
          error?.name === "VersionError" ||
          String(error?.message || "").includes("No matching document found for id");
        if (!isVersionConflict || attempt === maxAttempts) {
          throw error;
        }
      }
    }
  }

  getByPath(obj, path) {
    if (!path) return undefined;
    return path.split(".").reduce((acc, key) => {
      if (acc && Object.prototype.hasOwnProperty.call(acc, key)) {
        return acc[key];
      }
      return undefined;
    }, obj);
  }

  async recordAgentLogin({
    employeeId,
    keyboardEvents = [],
    mouseEvents = [],
    deviceId,
  }) {
    const sessionId = `session_${employeeId}_${Date.now()}`;
    const session = await Session.create({
      sessionId,
      employeeId,
      deviceId,
      keyboardEvents,
      mouseEvents,
      startTime: new Date(),
      status: "active",
    });

    return session;
  }

  async recordBehavior(sessionId, data) {
    return Session.findByIdAndUpdate(
      sessionId,
      { $push: { behaviorEvents: { data, timestamp: new Date() } } },
      { new: true }
    );
  }

  async endSession(sessionId, reason = "NORMAL") {
    return Session.findByIdAndUpdate(
      sessionId,
      {
        status: "ended",
        endTime: new Date(),
        endReason: reason
      },
      { new: true }
    );
  }

  async processTrackingData(employeeId, trackingData) {
    const modelService = global.modelService;
    if (!modelService) {
      throw new Error("Model service not initialized");
    }

    const prediction = await modelService.predict({
      employeeId,
      ...trackingData,
    });

    modelService.validateMlResponse(prediction);

    const itsScoreField =
      process.env.ML_RESPONSE_ITS_SCORE_FIELD || "itsScore";
    const riskLevelField =
      process.env.ML_RESPONSE_RISK_LEVEL_FIELD || "riskLevel";
    const confidenceField =
      process.env.ML_RESPONSE_CONFIDENCE_FIELD || "confidence";
    const riskFactorsField =
      process.env.ML_RESPONSE_RISK_FACTORS_FIELD || "riskFactors";

    let itsScore = this.getByPath(prediction, itsScoreField);
    if (itsScore === undefined || itsScore === null) {
      itsScore = this.getByPath(prediction, "predicted_its_score");
    }
    if (
      (itsScore === undefined || itsScore === null) &&
      Array.isArray(prediction?.predictions) &&
      prediction.predictions.length > 0
    ) {
      itsScore = prediction.predictions[0]?.predicted_its_score;
    }
    if (itsScore === undefined || itsScore === null) {
      throw new Error("ML model response missing ITS score");
    }
    itsScore = this.clampScore(itsScore);

    const employee = await Employee.findOne({ employeeId });
    const previousScore = employee?.itsScore?.current;
    itsScore = this.smoothScore(employeeId, itsScore, previousScore);

    const riskFactors = this.getByPath(prediction, riskFactorsField) || [];
    const currentTriggers = Array.isArray(riskFactors)
      ? riskFactors
          .map((item) => {
            if (typeof item === "string") return item.trim();
            if (item && typeof item === "object") {
              return String(
                item.trigger || item.code || item.parameter || item.name || ""
              ).trim();
            }
            return "";
          })
          .filter(Boolean)
      : [];

    const baselineAdjusted = await adjustScoreForBaseline(
      employeeId,
      itsScore,
      currentTriggers
    );
    itsScore = this.clampScore(baselineAdjusted.adjustedScore);

    const riskLevel =
      this.getByPath(prediction, riskLevelField) || this.mapRiskLevel(itsScore);
    const confidence = this.getByPath(prediction, confidenceField);

    const hour = new Date().getHours();
    const shift =
      hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";

    await ItsScoreHistory.create({
      employeeId,
      sessionId: trackingData.sessionId || "",
      itsScore,
      shift,
      dayOfWeek: new Date().getDay(),
      triggers: currentTriggers,
    });

    const fullRecord = await FullTrackingParameters.create({
      employeeId,
      ...trackingData,
      itsScore: {
        value: itsScore,
        riskLevel: riskLevel,
        confidence: confidence ?? 0,
        riskFactors: riskFactors,
      },
      processed: true,
    });

    const { safeParameters, focusLevel } =
      this.extractSafeParameters(trackingData);
    await EmployeeVisibleParameters.create({
      employeeId,
      sessionId: trackingData.sessionId,
      safeParameters,
      systemStatus: {
        cameraEnabled: trackingData.cameraIntegration?.userPresent ?? false,
        monitoringActive: true,
        connectionStatus: "online",
        lastSync: new Date(),
        dataQuality: "good",
      },
      wellnessIndicators: {
        overallStatus: itsScore >= 0.75 ? "review_needed" : "good",
        tip: "Keep up the good work!",
        focusLevel: focusLevel > 0.7 ? "high" : "moderate",
        stressIndicators: {
          level: itsScore >= 0.75 ? "high" : "low",
          suggestion: "Take breaks regularly",
        },
      },
      performance: {
        efficiency: itsScore < 0.4 ? "good" : "average",
        consistency: "consistent",
        improvementAreas: [],
        strengths: [],
      },
      processed: true,
    });

    await this.updateEmployeeScoreWithRetry(employeeId, itsScore, riskFactors);
    setImmediate(() => {
      updateEmployeeBaseline(employeeId).catch(() => {});
    });
    const currentWorkflow =
      this.getByPath(prediction, "detectedWorkflow") ||
      trackingData?.behavior?.activeWindowTitle ||
      trackingData?.visualMonitoring?.activeWindow ||
      "other";
    setImmediate(() => {
      detectBehavioralDrift(employeeId, itsScore, currentWorkflow).catch(() => {});
    });

    return {
      itsScore,
      riskLevel,
      recordId: fullRecord._id,
      baseline: {
        isGenuineAnomaly: baselineAdjusted.isGenuineAnomaly,
        suppressedTriggers: baselineAdjusted.suppressedTriggers,
      },
    };
  }

  mapRiskLevel(score) {
    const breachThreshold = getBreachThreshold();
    if (score >= 0.85) return "critical";
    if (score >= breachThreshold) return "high";
    if (score >= 0.3) return "medium";
    return "low";
  }

  buildWorkflowPayload(employee, sessionId, itsScore, riskLevel) {
    return {
      employeeId: employee?.employeeId || "",
      sessionId: sessionId || "",
      itsScore,
      riskLevel,
      triggeredBy: "system",
      workspaceId: employee?.workspaceId?.toString?.() || "unknown",
    };
  }

  extractSafeParameters(trackingData) {
    const clamp = (value, min, max) => {
      const n = Number(value);
      if (!Number.isFinite(n)) return min;
      return Math.min(max, Math.max(min, n));
    };

    const typingSpeed = clamp(
      trackingData.behavior?.typingSpeed ??
        trackingData.keystrokeDynamics?.typingSpeed ??
        0,
      0,
      200
    );
    const mouseSpeed = clamp(
      trackingData.behavior?.mouseSpeed ?? trackingData.mouseMovement?.speed ?? 0,
      0,
      1000
    );
    const typingRhythm = clamp(
      trackingData.keystrokeDynamics?.rhythmVariance ||
        (typingSpeed > 0 ? 50 : 0),
      0,
      100
    );
    const sessionDuration = trackingData.sessionData?.duration || 0;
    const appUsageTime =
      (trackingData.behavior?.appsUsed || 0) ||
      trackingData.systemUsage?.applicationPatterns?.reduce(
        (total, app) => total + (app.timeSpent || 0),
        0
      ) || 0;
    const breakFrequency = trackingData.sessionData?.breakFrequency || 0;
    const focusLevel = trackingData.cameraIntegration?.attentionScore || 0.8;

    const safeParameters = {
      typingSpeed: { value: typingSpeed, status: "normal", trend: "stable" },
      mouseSpeed: { value: mouseSpeed, status: "normal", trend: "stable" },
      typingRhythm: {
        value: typingRhythm,
        status: typingRhythm > 50 ? "irregular" : "consistent",
        description: "Your typing pattern consistency",
      },
      sessionDuration: {
        value: sessionDuration,
        status: sessionDuration > 240 ? "long" : "normal",
        recommendation: "Remember to take breaks regularly",
      },
      appUsageTime: {
        value: appUsageTime,
        topApps:
          trackingData.systemUsage?.applicationPatterns?.map((app) => ({
            name: app.name,
            time: app.timeSpent,
            category: this.normalizeVisibleAppCategory(app.category),
          })) || [],
        recommendation: "Balance your app usage",
      },
      breakPatterns: {
        lastBreak: null,
        breakFrequency: breakFrequency,
        recommendation: "Take short breaks to stay fresh",
      },
    };

    return { safeParameters, focusLevel };
  }
}

export default TrackingService;
