import mongoose from "mongoose";

const parseGeminiJson = (rawText) => {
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
    this.apiKey = process.env.GEMINI_API_KEY || "";
    this.model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
    this.enabled = (process.env.ENABLE_GEMINI_SUMMARY || "true").toLowerCase() === "true";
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

  isReady() {
    return this.enabled && Boolean(this.apiKey);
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

  async callGemini(prompt) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });

    if (!response.ok) {
      const payload = await response.text();
      throw new Error(`gemini_http_${response.status}: ${payload.slice(0, 300)}`);
    }

    const data = await response.json();
    const output = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return parseGeminiJson(output);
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

  async summarizeSession(employeeId, sessionId) {
    const { workflowEvents, itsHistory, moodSignals } = await this.loadSessionData(employeeId, sessionId);

    if (!this.isReady()) {
      return this.buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory);
    }

    const prompt = this.buildPrompt(employeeId, sessionId, workflowEvents, itsHistory, moodSignals);
    const parsed = await this.callGemini(prompt);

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
      generatedBy: "gemini",
    };
  }
}

export default SessionSummarizerService;
