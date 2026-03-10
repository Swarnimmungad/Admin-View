import mongoose from "mongoose";
import { groqComplete } from "./groqClient.js";

const parseSummaryJson = (rawText) => {
  if (!rawText || typeof rawText !== "string") {
    return null;
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
};

const inferRiskLevel = (score) => {
  if (score >= 0.85) return "critical";
  if (score >= 0.7) return "high";
  if (score >= 0.45) return "medium";
  return "low";
};

class SessionSummarizerService {
  constructor() {
    this.WorkflowEvent = this.getWorkflowEventModel();
    this.ItsScoreHistory = this.getItsScoreHistoryModel();
  }

  getWorkflowEventModel() {
    if (mongoose.models.WorkflowEventReplay) {
      return mongoose.models.WorkflowEventReplay;
    }

    const schema = new mongoose.Schema(
      {
        employeeId: String,
        sessionId: String,
        timestamp: Number,
        detectedWorkflow: String,
        riskIndicators: [String],
        confidenceScore: Number,
        frameDescription: String,
        moodSignal: mongoose.Schema.Types.Mixed,
      },
      { collection: "workflow_events", strict: false }
    );

    return mongoose.model("WorkflowEventReplay", schema);
  }

  getItsScoreHistoryModel() {
    if (mongoose.models.ItsScoreHistoryReplay) {
      return mongoose.models.ItsScoreHistoryReplay;
    }

    const schema = new mongoose.Schema(
      {
        employeeId: String,
        sessionId: String,
        itsScore: Number,
        triggers: [String],
        recordedAt: Date,
      },
      { collection: "its_score_history", strict: false }
    );

    return mongoose.model("ItsScoreHistoryReplay", schema);
  }

  async loadSessionData(employeeId, sessionId) {
    const [workflowEvents, itsHistory, moodSignals] = await Promise.all([
      this.WorkflowEvent.find({ employeeId, sessionId }).sort({ timestamp: 1 }).lean(),
      this.ItsScoreHistory.find({ employeeId, sessionId }).sort({ recordedAt: 1 }).limit(300).lean(),
      this.WorkflowEvent.find({
        employeeId,
        sessionId,
        moodSignal: { $exists: true, $ne: null },
      })
        .select("moodSignal timestamp")
        .sort({ timestamp: 1 })
        .lean(),
    ]);

    return { workflowEvents, itsHistory, moodSignals };
  }

  buildPrompt(employeeId, sessionId, workflowEvents, itsHistory, moodSignals) {
    const timelineText = workflowEvents
      .slice(-200)
      .map((event) => {
        const at = new Date(event.timestamp || Date.now()).toISOString();
        const indicators = Array.isArray(event.riskIndicators) ? event.riskIndicators.join(", ") : "";
        return `[${at}] workflow=${event.detectedWorkflow || "unknown"} indicators=${indicators}`;
      })
      .join("\n");

    const scoreText = itsHistory
      .slice(-200)
      .map((score) => {
        const at = new Date(score.recordedAt || Date.now()).toISOString();
        const triggers = Array.isArray(score.triggers) ? score.triggers.join(", ") : "";
        return `[${at}] its=${Number(score.itsScore || 0).toFixed(3)} triggers=${triggers}`;
      })
      .join("\n");

    const moodText = JSON.stringify(moodSignals.slice(-30));

    return [
      "You are an insider-threat analyst writing a concise session replay briefing for security admins.",
      "Return ONLY strict JSON with keys:",
      "summaryText, riskHighlights, timelineEvents, overallRiskAssessment, recommendedAction.",
      'recommendedAction must be one of: "monitor", "investigate", "escalate", "clear".',
      "No markdown. No code fences. No personal judgments. Be evidence-based.",
      `employeeId=${employeeId}`,
      `sessionId=${sessionId}`,
      "workflowTimeline:",
      timelineText || "No workflow timeline available",
      "itsScoreHistory:",
      scoreText || "No ITS score history available",
      `moodSignals=${moodText}`,
    ].join("\n");
  }

  async callSummarizer(prompt) {
    const threshold = Number.parseFloat(process.env.ITS_THRESHOLD ?? "0.7");
    const systemPrompt = `You are a professional insider threat security analyst. Write factual, objective briefings based only on behavioral data. Never speculate about intent. ITS score threshold for concern: ${threshold}`;
    const raw = await groqComplete(systemPrompt, prompt, 1000);
    return parseSummaryJson(raw || "");
  }

  buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory) {
    const latestScore = itsHistory.length ? Number(itsHistory[itsHistory.length - 1].itsScore || 0) : 0;
    return {
      employeeId,
      sessionId,
      summaryText:
        "Insufficient LLM output. Generated deterministic replay from available behavioral metadata.",
      riskHighlights: [
        `workflow_events=${workflowEvents.length}`,
        `its_samples=${itsHistory.length}`,
        `latest_its=${latestScore.toFixed(3)}`,
      ],
      timelineEvents: workflowEvents.slice(-10).map((event) => ({
        time: new Date(event.timestamp || Date.now()).toISOString(),
        event: event.detectedWorkflow || "workflow_observed",
        riskLevel: inferRiskLevel(Number(event.confidenceScore || latestScore || 0)),
      })),
      overallRiskAssessment: `Current risk posture appears ${inferRiskLevel(latestScore)} based on available evidence.`,
      recommendedAction: latestScore >= 0.7 ? "investigate" : "monitor",
      generatedAt: new Date(),
      generatedBy: "fallback",
    };
  }

  buildFallback(reason) {
    return {
      summaryText: `Session summary temporarily unavailable - ${reason}`,
      riskHighlights: [],
      timelineEvents: [],
      overallRiskAssessment: "unknown",
      recommendedAction: "Review raw activity data in the tracking parameters table",
      generatedAt: new Date(),
      generatedBy: "fallback",
    };
  }

  async summarizeSession(employeeId, sessionId) {
    try {
      const { workflowEvents, itsHistory, moodSignals } = await this.loadSessionData(employeeId, sessionId);
      const prompt = this.buildPrompt(employeeId, sessionId, workflowEvents, itsHistory, moodSignals);
      const raw = await groqComplete(
        `You are a professional insider threat security analyst. Write factual, objective briefings based only on behavioral data. Never speculate about intent. ITS score threshold for concern: ${Number.parseFloat(process.env.ITS_THRESHOLD ?? "0.7")}`,
        prompt,
        1000
      );

      if (!raw || !String(raw).trim()) {
        console.error("[Summarizer] Groq returned empty content");
        console.error("[Summarizer] Full response:", JSON.stringify(raw));
        return this.buildFallback("AI returned empty response");
      }

      const parsed = parseSummaryJson(raw);
      if (!parsed || typeof parsed !== "object") {
        return this.buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory);
      }

      return {
        employeeId,
        sessionId,
        summaryText: parsed.summaryText || "No summary generated.",
        riskHighlights: Array.isArray(parsed.riskHighlights) ? parsed.riskHighlights.slice(0, 10) : [],
        timelineEvents: Array.isArray(parsed.timelineEvents) ? parsed.timelineEvents.slice(0, 30) : [],
        overallRiskAssessment: parsed.overallRiskAssessment || "No assessment generated.",
        recommendedAction: ["monitor", "investigate", "escalate", "clear"].includes(parsed.recommendedAction)
          ? parsed.recommendedAction
          : "monitor",
        generatedAt: new Date(),
        generatedBy: "groq",
      };
    } catch (err) {
      console.error("[Summarizer] Groq call failed:", err.message);
      if (err?.status) console.error("[Summarizer] HTTP status:", err.status);
      return this.buildFallback(err.message);
    }
  }
}

export default SessionSummarizerService;
