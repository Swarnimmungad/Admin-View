
import Employee from "../models/Employee.js";
import bcrypt from "bcryptjs";
import TrackingService from "./TrackingService.js";
import ModelService from "./ModelService.js";

export const secureLogin = async (req, res) => {
  try {
    const {
      employeeId,
      password,
      keyboardEvents,
      mouseEvents,
      deviceId,
      behaviorSummary 
    } = req.body;

    const employee = await Employee.findOne({ employeeId });
    if (!employee) {
      return res.json({ allow: false, reason: "Employee not found" });
    }

    const isMatch = await bcrypt.compare(password, employee.password);
    if (!isMatch) {
      return res.json({ allow: false, reason: "Invalid credentials" });
    }
    const trackingService = new TrackingService();
    const modelService = new ModelService();

    const session = await trackingService.recordAgentLogin({
      employeeId,
      keyboardEvents,
      mouseEvents,
      deviceId
    });

    const prediction = await modelService.predict({
      sessionId: session.sessionId,
      employeeId,
      ...behaviorSummary
    });

    const getByPath = (obj, path) => {
      if (!path) return undefined;
      return path.split(".").reduce((acc, key) => {
        if (acc && Object.prototype.hasOwnProperty.call(acc, key)) {
          return acc[key];
        }
        return undefined;
      }, obj);
    };

    const itsScoreField =
      process.env.ML_RESPONSE_ITS_SCORE_FIELD || "itsScore";
    const riskLevelField =
      process.env.ML_RESPONSE_RISK_LEVEL_FIELD || "riskLevel";

    const itsScore = getByPath(prediction, itsScoreField);
    if (itsScore === undefined || itsScore === null) {
      return res.status(500).json({
        allow: false,
        reason: "ML model response missing ITS score",
      });
    }

    const riskLevel =
      getByPath(prediction, riskLevelField) ||
      (itsScore >= 0.75
        ? "critical"
        : itsScore >= 0.5
        ? "high"
        : itsScore >= 0.25
        ? "medium"
        : "low");

    const allow = itsScore < 0.8;

    session.itsScore = itsScore;
    session.riskClass = riskLevel;
    await session.save();

    return res.json({
      allow,
      itsScore: itsScore,
      riskClass: riskLevel,
      sessionId: session._id,
      reason: allow
        ? "Login allowed"
        : "High insider threat probability"
    });
  } catch (err) {
    console.error("❌ Agent secure login error:", err);
    return res.status(500).json({
      allow: false,
      reason: "Internal server error"
    });
  }
};
