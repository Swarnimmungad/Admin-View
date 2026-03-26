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
  };
};

router.get(
  "/session-summary/:employeeId/:sessionId",
  adminAuthMiddleware,
  async (req, res) => {
    try {
      const { employeeId, sessionId } = req.params;
      if (!employeeId || !sessionId) {
        return res.status(400).json({
          success: false,
          error: "employeeId and sessionId are required",
        });
      }

      const summary = await sessionSummarizerService.summarizeSession(
        employeeId,
        sessionId
      );
      const normalized = normalizeSummaryShape(summary);

      return res.json({
        success: true,
        ...normalized,
        data: normalized,
      });
    } catch (error) {
      logger.error("session_replay_summary_failed", {
        employeeId: req.params.employeeId,
        sessionId: req.params.sessionId,
        error: error.message,
      });
      return res.status(500).json({
        success: false,
        error: "Failed to generate session summary",
        details: error.message,
      });
    }
  }
);

export default router;
