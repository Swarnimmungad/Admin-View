import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import SessionSummarizerService from "../services/SessionSummarizerService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();
const sessionSummarizerService = new SessionSummarizerService();
const ACTIVE_SESSION_STALE_MS = 10 * 60 * 1000;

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
    sessionId: parsed?.sessionId || null,
    sessionStartedAt: parsed?.sessionStartedAt || null,
    sessionEndedAt: parsed?.sessionEndedAt || null,
    generatedAt: parsed?.generatedAt || null,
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

const isSessionFresh = (session) => {
  if (!session) return false;
  const lastActivity =
    session.lastHeartbeat ||
    session.agentLastSeen ||
    session.updatedAt ||
    session.startTime ||
    session.createdAt;
  if (!lastActivity) return false;
  const ageMs = Date.now() - new Date(lastActivity).getTime();
  return Number.isFinite(ageMs) && ageMs < ACTIVE_SESSION_STALE_MS;
};

const hasRenderableSummary = (summary) => {
  if (!summary || typeof summary !== "object") return false;
  const summaryText = String(summary.summaryText || "").trim().toLowerCase();
  const sourceCounts = summary.sourceDataCounts || {};
  const hasSourceData =
    Number(sourceCounts.workflowEvents || 0) > 0 ||
    Number(sourceCounts.itsHistory || 0) > 0 ||
    Number(sourceCounts.moodSignals || 0) > 0 ||
    Number(sourceCounts.trackingData || 0) > 0;

  return (
    hasSourceData ||
    (Array.isArray(summary.timelineEvents) && summary.timelineEvents.length > 0) ||
    (Array.isArray(summary.riskHighlights) && summary.riskHighlights.length > 0) ||
    (summaryText.length > 0 &&
      !summaryText.includes("session is just starting") &&
      !summaryText.includes("no summary available"))
  );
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

    if (!currentSession || !isSessionFresh(currentSession)) {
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

    const summary = await sessionSummarizerService.summarizeSession(employeeId, activeSessionId, {
      sessionDoc: currentSession,
      persist: false,
    });
    let normalized = normalizeSummaryShape(summary);

    if (!hasRenderableSummary(summary)) {
      const historicalSummaries = await sessionSummarizerService.listHistoricalSummaries(
        employeeId,
        25
      );
      const fallbackSummary = historicalSummaries.find(hasRenderableSummary);
      if (fallbackSummary) {
        normalized = {
          ...normalizeSummaryShape(fallbackSummary),
          message: "Showing latest replay with captured session data.",
        };
      }
    }

    return res.json({
      success: true,
      sessionId: normalized.sessionId || activeSessionId,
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
  "/session-history/:employeeId",
  adminAuthMiddleware,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const limit = Math.min(Math.max(Number(req.query.limit || 5), 1), 20);
      const history = await sessionSummarizerService.listHistoricalSummaries(employeeId, limit);
      return res.json({
        success: true,
        summaries: history.map((summary) => normalizeSummaryShape(summary)),
      });
    } catch (error) {
      logger.error("session_replay_history_failed", {
        employeeId: req.params.employeeId,
        error: error.message,
      });
      return res.status(500).json({
        success: false,
        error: "Failed to load session history",
        details: error.message,
      });
    }
  }
);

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
