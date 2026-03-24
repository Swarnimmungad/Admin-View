import mongoose from "mongoose";
import Groq from "groq-sdk";
import DataSyncService from "./DataSync.js";

const getGroqClient = () =>
  new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });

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

const isGroqRateLimitError = (error) =>
  error?.status === 429 ||
  error?.code === "rate_limit_exceeded" ||
  /rate limit|too many requests|quota/i.test(String(error?.message || ""));

const GROQ_SUMMARY_BACKOFF_MS = Number(
  process.env.GROQ_SUMMARY_BACKOFF_MS || 3 * 60 * 60 * 1000,
);
let groqSummaryBackoffUntil = 0;

class SessionSummarizerService {
  constructor() {
    this.dataSyncService = new DataSyncService();
    this.WorkflowEvent = this.getWorkflowEventModel();
    this.ItsScoreHistory = this.getItsScoreHistoryModel();
    this.Event = this.getEventModel();
  }

  getEmployeeConnection() {
    return (
      this.dataSyncService.employeeDB ||
      mongoose.connection
    );
  }

  getWorkflowEventModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.WorkflowEventReplay) {
      return connection.models.WorkflowEventReplay;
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

    return connection.model("WorkflowEventReplay", schema);
  }

  getItsScoreHistoryModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.ItsScoreHistoryReplay) {
      return connection.models.ItsScoreHistoryReplay;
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

    return connection.model("ItsScoreHistoryReplay", schema);
  }

  getEventModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.EventReplay) {
      return connection.models.EventReplay;
    }

    const schema = new mongoose.Schema({}, { collection: "events", strict: false });
    return connection.model("EventReplay", schema);
  }

  buildWorkflowFallback(trackingData = [], eventDocs = []) {
    const workflowFromTracking = trackingData.flatMap((item) => {
      const fileEvents = Array.isArray(item?.behavior?.recentFileEvents)
        ? item.behavior.recentFileEvents
        : [];
      const fileMoves = Array.isArray(item?.fileSystemActivity?.lastSevenFiles)
        ? item.fileSystemActivity.lastSevenFiles
        : [];

      const cards = [];

      const screenRisk = Number(
        item?.visualMonitoring?.contentRiskScore ??
          item?.itsScore?.value ??
          0,
      );
      const screenWindow = item?.visualMonitoring?.activeWindow;
      if (screenWindow || screenRisk > 0) {
        cards.push({
          employeeId: item.employeeId,
          sessionId: item.sessionId,
          timestamp: new Date(item.timestamp || Date.now()).getTime(),
          detectedWorkflow: "screen_monitoring",
          riskIndicators: screenRisk >= 0.7 ? ["screen_risk_high"] : [],
          confidenceScore: Number(screenRisk.toFixed(3)),
          frameDescription: screenWindow
            ? `Screen activity observed in ${screenWindow}`
            : "Screen monitoring active",
        });
      }

      fileEvents.forEach((event) => {
        cards.push({
          employeeId: item.employeeId,
          sessionId: item.sessionId,
          timestamp: new Date(event?.timestamp || item.timestamp || Date.now()).getTime(),
          detectedWorkflow: event?.action ? `file_${event.action}` : "file_activity",
          riskIndicators: [event?.directory_class || event?.directoryClass || event?.filetype || "workspace"],
          confidenceScore: Number(item?.itsScore?.value || 0),
          frameDescription: `${event?.action || "open"} ${event?.filetype || "file"} in ${event?.directory_class || event?.directoryClass || "workspace"}`,
        });
      });

      fileMoves.forEach((event) => {
        cards.push({
          employeeId: item.employeeId,
          sessionId: item.sessionId,
          timestamp: new Date(event?.accessTime || item.timestamp || Date.now()).getTime(),
          detectedWorkflow: event?.operation ? `file_${event.operation}` : "file_activity",
          riskIndicators: [event?.riskLevel || event?.fileType || "workspace"],
          confidenceScore: Number(item?.itsScore?.value || 0),
          frameDescription: `${event?.operation || "open"} ${event?.fileName || event?.filePath || "file"}`,
        });
      });

      return cards;
    });

    const workflowFromEvents = eventDocs
      .filter((event) => event?.snapshot?.safe_signals?.screenIntelligence)
      .map((event) => {
        const screenIntelligence = event.snapshot.safe_signals.screenIntelligence;
        return {
          employeeId: event.user_id,
          sessionId: event.sessionId || "",
          timestamp: new Date(event.ts || Date.now()).getTime(),
          detectedWorkflow: screenIntelligence.category || "screen_analysis",
          riskIndicators: Array.isArray(screenIntelligence.keywordHits)
            ? screenIntelligence.keywordHits.map((item) => item.word).filter(Boolean)
            : [],
          confidenceScore: Number(screenIntelligence.confidence || 0),
          frameDescription:
            screenIntelligence.summary ||
            event.window_title ||
            event.app_name ||
            "Screen analysis completed",
          moodSignal: event.snapshot.safe_signals?.moodSignal || null,
        };
      });

    return [...workflowFromTracking, ...workflowFromEvents]
      .sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0))
      .slice(-60);
  }

  buildScoreFallback(trackingData = []) {
    return trackingData
      .map((item) => ({
        employeeId: item.employeeId,
        sessionId: item.sessionId,
        itsScore: Number(item?.itsScore?.value || 0),
        triggers: Array.isArray(item?.itsScore?.riskFactors)
          ? item.itsScore.riskFactors
          : [],
        recordedAt: item?.timestamp || new Date(),
      }))
      .filter((item) => Number.isFinite(item.itsScore));
  }

  async loadSessionData(employeeId, sessionId) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.WorkflowEvent = this.getWorkflowEventModel();
    this.ItsScoreHistory = this.getItsScoreHistoryModel();
    this.Event = this.getEventModel();

    const FullTrackingParameters =
      this.dataSyncService.employeeModels.FullTrackingParameters;

    const [workflowEventsRaw, itsHistoryRaw, moodSignalsRaw, trackingData, eventDocs] = await Promise.all([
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
      FullTrackingParameters.find({ employeeId, sessionId })
        .sort({ timestamp: 1 })
        .limit(300)
        .lean(),
      this.Event.find({
        user_id: employeeId,
        $or: [{ sessionId }, { "snapshot.present": true }],
      })
        .sort({ ts: 1 })
        .limit(200)
        .lean(),
    ]);

    const workflowEvents =
      workflowEventsRaw.length > 0
        ? workflowEventsRaw
        : this.buildWorkflowFallback(trackingData, eventDocs);
    const itsHistory =
      itsHistoryRaw.length > 0
        ? itsHistoryRaw
        : this.buildScoreFallback(trackingData);
    const moodSignals =
      moodSignalsRaw.length > 0
        ? moodSignalsRaw
        : eventDocs
            .filter((event) => event?.snapshot?.safe_signals?.moodSignal)
            .map((event) => ({
              moodSignal: event.snapshot.safe_signals.moodSignal,
              timestamp: event.ts || Date.now(),
            }));

    return { workflowEvents, itsHistory, moodSignals, trackingData, eventDocs };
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

  buildSummaryMessages(employeeId, sessionId, sessionData) {
    const { workflowEvents, itsHistory, moodSignals } = sessionData;
    const threshold = Number.parseFloat(process.env.ITS_THRESHOLD ?? "0.7");
    return [
      {
        role: "system",
        content: `You are a professional insider threat security analyst. Write factual, objective briefings based only on behavioral data. Never speculate about intent. ITS score threshold for concern: ${threshold}`,
      },
      {
        role: "user",
        content: this.buildPrompt(
          employeeId,
          sessionId,
          workflowEvents,
          itsHistory,
          moodSignals,
        ),
      },
    ];
  }

  async callGroq(messages, maxTokens = 1000) {
    const groq = getGroqClient();
    const completion = await groq.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages,
      max_tokens: maxTokens,
      temperature: 0.3,
    });

    if (!completion || !completion.choices || completion.choices.length === 0) {
      throw new Error("Groq returned no choices in response");
    }

    const content = completion.choices[0]?.message?.content;
    if (!content || content.trim().length === 0) {
      throw new Error(
        "Groq returned empty content in choices[0].message.content",
      );
    }

    return content;
  }

  async callGroqWithRetry(messages, maxTokens = 1000) {
    const MAX_RETRIES = 3;
    let lastError;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const content = await this.callGroq(messages, maxTokens);
        if (attempt > 1) {
          console.log(`[Summarizer] Groq succeeded on attempt ${attempt}`);
        }
        return content;
      } catch (err) {
        lastError = err;
        console.error(
          `[Summarizer] Groq attempt ${attempt} failed:`,
          err.message,
        );
        if (attempt < MAX_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
      }
    }

    throw lastError;
  }

  buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory, trackingData = []) {
    const latestScore = itsHistory.length ? Number(itsHistory[itsHistory.length - 1].itsScore || 0) : 0;
    const latestTracking = trackingData[trackingData.length - 1] || null;
    const windowTitle = latestTracking?.visualMonitoring?.activeWindow || "current workspace";
    const fileActivityCount = trackingData.reduce((sum, item) => {
      const recentFileEvents = Array.isArray(item?.behavior?.recentFileEvents)
        ? item.behavior.recentFileEvents.length
        : 0;
      const fileMoves = Array.isArray(item?.fileSystemActivity?.lastSevenFiles)
        ? item.fileSystemActivity.lastSevenFiles.length
        : 0;
      return sum + recentFileEvents + fileMoves;
    }, 0);
    const latestSummaryText =
      workflowEvents.length > 0
        ? `Session replay built from ${workflowEvents.length} observed workflow checkpoints. Latest activity centered on ${windowTitle} with an ITS score of ${latestScore.toFixed(3)}.`
        : `Session replay built from ${trackingData.length} behavioral samples. Latest activity centered on ${windowTitle} with an ITS score of ${latestScore.toFixed(3)}.`;
    return {
      employeeId,
      sessionId,
      summaryText: latestSummaryText,
      riskHighlights: [
        `workflow_events=${workflowEvents.length}`,
        `its_samples=${itsHistory.length}`,
        `latest_its=${latestScore.toFixed(3)}`,
        `file_activity=${fileActivityCount}`,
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

  buildRateLimitedSummary() {
    return {
      summaryText:
        "Session replay summary is not available right now. Please try again after a few hours.",
      riskHighlights: [],
      overallRiskAssessment: "unavailable",
      recommendedAction: "monitor",
      timelineEvents: [],
      groqFailed: true,
      rateLimited: true,
      generatedAt: new Date(),
      generatedBy: "fallback",
    };
  }

  async summarizeSession(employeeId, sessionId) {
    try {
      if (Date.now() < groqSummaryBackoffUntil) {
        return this.buildRateLimitedSummary();
      }

      const sessionData = await this.loadSessionData(employeeId, sessionId);
      const { workflowEvents, itsHistory, trackingData } = sessionData;
      if ((workflowEvents.length > 0 || itsHistory.length > 0 || trackingData.length > 0) && !process.env.GROQ_API_KEY) {
        return this.buildFallbackSummary(
          employeeId,
          sessionId,
          workflowEvents,
          itsHistory,
          trackingData,
        );
      }
      const messages = this.buildSummaryMessages(employeeId, sessionId, sessionData);
      const content = await this.callGroqWithRetry(messages);

      try {
        const parsed = JSON.parse(content);
        if (
          /insufficient data/i.test(String(parsed.summaryText || "")) &&
          (!Array.isArray(parsed.timelineEvents) || parsed.timelineEvents.length === 0) &&
          (workflowEvents.length > 0 || itsHistory.length > 0 || trackingData.length > 0)
        ) {
          return this.buildFallbackSummary(
            employeeId,
            sessionId,
            workflowEvents,
            itsHistory,
            trackingData,
          );
        }
        return {
          employeeId,
          sessionId,
          summaryText: parsed.summaryText || "No summary generated.",
          riskHighlights: Array.isArray(parsed.riskHighlights)
            ? parsed.riskHighlights.slice(0, 10)
            : [],
          timelineEvents: Array.isArray(parsed.timelineEvents)
            ? parsed.timelineEvents.slice(0, 30)
            : [],
          overallRiskAssessment:
            parsed.overallRiskAssessment || "No assessment generated.",
          recommendedAction: [
            "monitor",
            "investigate",
            "escalate",
            "clear",
          ].includes(parsed.recommendedAction)
            ? parsed.recommendedAction
            : "monitor",
          generatedAt: new Date(),
          generatedBy: "groq",
        };
      } catch {
        if (!String(content).trim()) {
          return this.buildFallback("AI returned empty response");
        }

        if (!parseSummaryJson(content)) {
          return {
            employeeId,
            sessionId,
            summaryText: content,
            riskHighlights: [],
            overallRiskAssessment: "unknown",
            recommendedAction: "Review raw tracking data",
            timelineEvents: [],
            generatedAt: new Date(),
            generatedBy: "groq",
          };
        }

        return this.buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory, trackingData);
      }
    } catch (err) {
      console.error("[Summarizer] All Groq attempts failed:", err.message);
      if (isGroqRateLimitError(err)) {
        groqSummaryBackoffUntil = Date.now() + GROQ_SUMMARY_BACKOFF_MS;
        return this.buildRateLimitedSummary();
      }
      return {
        summaryText:
          "Session replay summary is not available right now. Please try again later.",
        riskHighlights: [],
        overallRiskAssessment: "unknown",
        recommendedAction: "Review raw tracking data in the parameters table",
        timelineEvents: [],
        groqFailed: true,
      };
    }
  }
}

export default SessionSummarizerService;
