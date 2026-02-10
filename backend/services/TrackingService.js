
import Session from "../models/Session.js";
import FullTrackingParameters from "../models/FullTrackingParameters.js";
import EmployeeVisibleParameters from "../models/EmployeeVisibleParameters.js";
import Employee from "../models/Employee.js";


class TrackingService {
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

    const riskLevel =
      this.getByPath(prediction, riskLevelField) || this.mapRiskLevel(itsScore);
    const confidence = this.getByPath(prediction, confidenceField);
    const riskFactors = this.getByPath(prediction, riskFactorsField) || [];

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

    const employee = await Employee.findOne({ employeeId });
    if (employee) {
      employee.itsScore.current = itsScore;
      employee.addScoreToHistory(
        itsScore,
        riskFactors.map((f) => ({ parameter: f }))
      );
      employee.updateRiskLevel();
      await employee.save();
    }

    return {
      itsScore,
      riskLevel,
      recordId: fullRecord._id,
    };
  }

  mapRiskLevel(score) {
    if (score >= 0.75) return "critical";
    if (score >= 0.5) return "high";
    if (score >= 0.25) return "medium";
    return "low";
  }

  extractSafeParameters(trackingData) {
    const typingSpeed = trackingData.keystrokeDynamics?.typingSpeed || 0;
    const mouseSpeed = trackingData.mouseMovement?.speed || 0;
    const typingRhythm = trackingData.keystrokeDynamics?.rhythmVariance || 0;
    const sessionDuration = trackingData.sessionData?.duration || 0;
    const appUsageTime =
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
            category: app.category || "Other",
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
