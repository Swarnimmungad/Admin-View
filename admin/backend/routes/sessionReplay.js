import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import SessionSummarizerService from "../services/SessionSummarizerService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();
const sessionSummarizerService = new SessionSummarizerService();

const normalizeSummaryShape = (raw) => {
  let parsed = raw;

  if (typeof parsed === "string") {
    const clean = parsed
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .trim();
    try {
      parsed = JSON.parse(clean);
    } catch {
      parsed = {
        summaryText: clean,
      };
    }
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    typeof parsed.summaryText === "string"
  ) {
    const cleanSummaryText = parsed.summaryText
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .trim();

    if (cleanSummaryText.startsWith("{") || cleanSummaryText.startsWith("[")) {
      try {
        parsed = {
          ...parsed,
          ...JSON.parse(cleanSummaryText),
        };
      } catch {
        // Keep the original response when embedded JSON parsing fails.
      }
    }
  }

  return {
    summaryText:
      parsed?.summaryText ||
      parsed?.summary ||
      parsed?.content?.[0]?.text ||
      "No summary available.",
    riskHighlights: Array.isArray(parsed?.riskHighlights)
      ? parsed.riskHighlights
      : [],
    timelineEvents: Array.isArray(parsed?.timelineEvents)
      ? parsed.timelineEvents
      : [],
    recommendedAction:
      parsed?.recommendedAction ||
      parsed?.recommended_action ||
      "Clear",
    overallRisk:
      parsed?.overallRisk ||
      parsed?.overallRiskAssessment ||
      "STABLE",
    rateLimited: Boolean(parsed?.rateLimited),
    groqFailed: Boolean(parsed?.groqFailed),
    noSession: Boolean(parsed?.noSession),
    message: parsed?.message || null,
  };
};

const resolveActiveSession = async (employeeId) => {
  await sessionSummarizerService.dataSyncService.setupEmployeeDBConnection();
  const Session = sessionSummarizerService.dataSyncService.employeeModels.Session;

  if (!Session) {
    throw new Error("Employee session model is unavailable");
  }

  const currentSession = await Session.findOne({
    employeeId,
    status: "active",
  })
    .sort({ startTime: -1, createdAt: -1 })
    .lean();

  return currentSession;
};

const handleSessionSummary = async (req, res) => {
  try {
    const { employeeId } = req.params;
    if (!employeeId) {
      return res.status(400).json({
        success: false,
        error: "employeeId is required",
      });
    }

    const currentSession = await resolveActiveSession(employeeId);

    if (!currentSession) {
      return res.json({
        success: true,
        summaryText: null,
        riskHighlights: [],
        timelineEvents: [],
        recommendedAction: "Clear",
        overallRisk: "STABLE",
        noSession: true,
        message: "No active session",
      });
    }

    const activeSessionId =
      currentSession.sessionId || currentSession._id?.toString();

    if (!activeSessionId) {
      return res.json({
        success: true,
        summaryText: null,
        riskHighlights: [],
        timelineEvents: [],
        recommendedAction: "Clear",
        overallRisk: "STABLE",
        noSession: true,
        message: "No active session",
      });
    }

    const summary = await sessionSummarizerService.summarizeSession(
      employeeId,
      activeSessionId
    );
    const normalized = normalizeSummaryShape(summary);

    return res.json({
      success: true,
      sessionId: activeSessionId,
      ...normalized,
      data: normalized,
    });
  } catch (error) {
    logger.error("session_replay_summary_failed", {
      employeeId: req.params.employeeId,
      requestedSessionId: req.params.sessionId || null,
      error: error.message,
    });
    return res.status(500).json({
      success: false,
      error: "Failed to generate session summary",
      details: error.message,
    });
  }
};

router.get(
  "/session-summary/:employeeId",
  adminAuthMiddleware,
  handleSessionSummary
);

router.get(
  "/session-summary/:employeeId/:sessionId",
  adminAuthMiddleware,
  handleSessionSummary
);

export default router;
