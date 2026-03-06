import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import SessionSummarizerService from "../services/SessionSummarizerService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();
const sessionSummarizerService = new SessionSummarizerService();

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

      return res.json({
        success: true,
        data: summary,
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
