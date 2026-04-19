import mongoose from "mongoose";
import Groq from "groq-sdk";
import DataSyncService from "./DataSync.js";
import { markGroqSuccess } from "./providerHealth.js";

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
    this.Session = this.getSessionModel();
    this.WorkflowEvent = this.getWorkflowEventModel();
    this.ItsScoreHistory = this.getItsScoreHistoryModel();
    this.Event = this.getEventModel();
    this.Consent = this.getConsentModel();
    this.SessionReplaySummary = this.getSessionReplaySummaryModel();
  }

  getEmployeeConnection() {
    return this.dataSyncService.employeeDB || mongoose.connection;
  }

  getSessionModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.SessionReplaySource) {
      return connection.models.SessionReplaySource;
    }

    const schema = new mongoose.Schema({}, { collection: "sessions", strict: false });
    return connection.model("SessionReplaySource", schema);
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

  getConsentModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.ConsentReplay) {
      return connection.models.ConsentReplay;
    }

    const schema = new mongoose.Schema(
      {
        orgId: String,
        userId: String,
        deviceId: String,
        consentEnabled: Boolean,
        scopes: {
          screenshots: Boolean,
          webcam: Boolean,
        },
        enabledAt: Date,
        disabledAt: Date,
        lastUpdatedAt: Date,
      },
      { collection: "consents", strict: false },
    );

    return connection.model("ConsentReplay", schema);
  }

  getSessionReplaySummaryModel() {
    const connection = this.getEmployeeConnection();
    if (connection.models.SessionReplaySummary) {
      return connection.models.SessionReplaySummary;
    }

    const schema = new mongoose.Schema(
      {
        employeeId: String,
        sessionId: String,
        sessionStatus: String,
        sessionStartedAt: Date,
        sessionEndedAt: Date,
        summaryText: String,
        riskHighlights: [String],
        timelineEvents: [mongoose.Schema.Types.Mixed],
        overallRiskAssessment: String,
        recommendedAction: String,
        generatedAt: Date,
        generatedBy: String,
        sourceDataCounts: {
          workflowEvents: Number,
          itsHistory: Number,
          moodSignals: Number,
          trackingData: Number,
        },
      },
      { collection: "session_replay_summaries", strict: false, timestamps: true }
    );

    schema.index({ employeeId: 1, sessionId: 1 }, { unique: true });
    schema.index({ employeeId: 1, sessionEndedAt: -1, generatedAt: -1 });

    return connection.model("SessionReplaySummary", schema);
  }

  normalizeSessionIdentifier(sessionId) {
    return String(sessionId || "").trim();
  }

  normalizeDate(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  buildSessionRangeFilter(sessionDoc) {
    const start = this.normalizeDate(
      sessionDoc?.startTime || sessionDoc?.createdAt || sessionDoc?.startedAt,
    );
    const end = this.normalizeDate(sessionDoc?.endTime || sessionDoc?.endedAt || null);
    return { start, end };
  }

  filterRecordsToSessionWindow(records, timestampAccessor, sessionDoc) {
    const { start, end } = this.buildSessionRangeFilter(sessionDoc);
    if (!start && !end) {
      return records;
    }

    return records.filter((record) => {
      const ts = this.normalizeDate(timestampAccessor(record));
      if (!ts) return true;
      if (start && ts < start) return false;
      if (end && ts > end) return false;
      return true;
    });
  }

  buildSourceDataCounts(sessionData = {}) {
    return {
      workflowEvents: sessionData.workflowEvents?.length || 0,
      itsHistory: sessionData.itsHistory?.length || 0,
      moodSignals: sessionData.moodSignals?.length || 0,
      trackingData: sessionData.trackingData?.length || 0,
    };
  }

  async hasAiConsentForSession(employeeId, sessionDoc = null) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.Consent = this.getConsentModel();

    const consentDocs = await this.Consent.find({
      userId: employeeId,
      consentEnabled: true,
      "scopes.screenshots": true,
      "scopes.webcam": true,
    })
      .sort({ enabledAt: -1, lastUpdatedAt: -1, updatedAt: -1 })
      .lean();

    if (!consentDocs.length) {
      return false;
    }

    const { start, end } = this.buildSessionRangeFilter(sessionDoc);
    if (!start && !end) {
      return true;
    }

    return consentDocs.some((consent) => {
      const enabledAt = this.normalizeDate(consent?.enabledAt || consent?.lastUpdatedAt || consent?.createdAt);
      const disabledAt = this.normalizeDate(consent?.disabledAt);
      if (start && enabledAt && enabledAt > (end || start)) {
        return false;
      }
      if (start && disabledAt && disabledAt < start) {
        return false;
      }
      return true;
    });
  }

  normalizeSummaryRecord(summary, sessionDoc = null) {
    return {
      employeeId: summary.employeeId,
      sessionId: this.normalizeSessionIdentifier(summary.sessionId || sessionDoc?.sessionId || sessionDoc?._id),
      sessionStatus: sessionDoc?.status || summary.sessionStatus || null,
      sessionStartedAt:
        this.normalizeDate(summary.sessionStartedAt) ||
        this.normalizeDate(sessionDoc?.startTime || sessionDoc?.createdAt || sessionDoc?.startedAt),
      sessionEndedAt:
        this.normalizeDate(summary.sessionEndedAt) ||
        this.normalizeDate(sessionDoc?.endTime || sessionDoc?.endedAt || null),
      summaryText: summary.summaryText || "No summary generated.",
      riskHighlights: Array.isArray(summary.riskHighlights) ? summary.riskHighlights.slice(0, 10) : [],
      timelineEvents: Array.isArray(summary.timelineEvents) ? summary.timelineEvents.slice(0, 30) : [],
      overallRiskAssessment:
        summary.overallRiskAssessment || summary.overallRisk || "No assessment generated.",
      recommendedAction: summary.recommendedAction || "monitor",
      generatedAt: this.normalizeDate(summary.generatedAt) || new Date(),
      generatedBy: summary.generatedBy || "fallback",
      sourceDataCounts: summary.sourceDataCounts || null,
    };
  }

  async findStoredSummary(employeeId, sessionId) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.SessionReplaySummary = this.getSessionReplaySummaryModel();
    return this.SessionReplaySummary.findOne({
      employeeId,
      sessionId: this.normalizeSessionIdentifier(sessionId),
    })
      .sort({ generatedAt: -1, updatedAt: -1 })
      .lean();
  }

  async persistSessionSummary(employeeId, sessionId, summary, sessionDoc = null, sessionData = null) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.SessionReplaySummary = this.getSessionReplaySummaryModel();

    const normalized = this.normalizeSummaryRecord(
      {
        ...summary,
        employeeId,
        sessionId: this.normalizeSessionIdentifier(sessionId),
        sourceDataCounts: sessionData ? this.buildSourceDataCounts(sessionData) : summary.sourceDataCounts,
      },
      sessionDoc,
    );

    await this.SessionReplaySummary.findOneAndUpdate(
      { employeeId, sessionId: normalized.sessionId },
      { $set: normalized },
      { upsert: true, new: true },
    );

    return normalized;
  }

  async listStoredSummaries(employeeId, limit = 10) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.SessionReplaySummary = this.getSessionReplaySummaryModel();
    return this.SessionReplaySummary.find({ employeeId })
      .sort({ sessionEndedAt: -1, generatedAt: -1 })
      .limit(limit)
      .lean();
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

  async loadSessionData(employeeId, sessionId, sessionDoc = null) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.Session = this.getSessionModel();
    this.WorkflowEvent = this.getWorkflowEventModel();
    this.ItsScoreHistory = this.getItsScoreHistoryModel();
    this.Event = this.getEventModel();

    const normalizedSessionId = this.normalizeSessionIdentifier(sessionId);
    const FullTrackingParameters = this.dataSyncService.employeeModels.FullTrackingParameters;

    let resolvedSessionDoc = sessionDoc || null;
    if (!resolvedSessionDoc) {
      const query = { employeeId, sessionId: normalizedSessionId };
      if (mongoose.Types.ObjectId.isValid(normalizedSessionId)) {
        query.$or = [
          { sessionId: normalizedSessionId },
          { _id: new mongoose.Types.ObjectId(normalizedSessionId) },
        ];
        delete query.sessionId;
      }
      resolvedSessionDoc = await this.Session.findOne(query).lean();
    }

    const [workflowEventsRaw, itsHistoryRaw, moodSignalsRaw, trackingDataRaw, eventDocsRaw] = await Promise.all([
      this.WorkflowEvent.find({ employeeId, sessionId: normalizedSessionId }).sort({ timestamp: 1 }).lean(),
      this.ItsScoreHistory.find({ employeeId, sessionId: normalizedSessionId }).sort({ recordedAt: 1 }).limit(300).lean(),
      this.WorkflowEvent.find({
        employeeId,
        sessionId: normalizedSessionId,
        moodSignal: { $exists: true, $ne: null },
      })
        .select("moodSignal timestamp")
        .sort({ timestamp: 1 })
        .lean(),
      FullTrackingParameters.find({ employeeId, sessionId: normalizedSessionId })
        .sort({ timestamp: 1 })
        .limit(300)
        .lean(),
      this.Event.find({
        user_id: employeeId,
        sessionId: normalizedSessionId,
      })
        .sort({ ts: 1 })
        .limit(200)
        .lean(),
    ]);

    const filteredWorkflowEvents = workflowEventsRaw.length > 0
      ? this.filterRecordsToSessionWindow(workflowEventsRaw, (event) => event?.timestamp, resolvedSessionDoc)
      : [];
    const filteredTrackingData = this.filterRecordsToSessionWindow(
      trackingDataRaw,
      (item) => item?.timestamp,
      resolvedSessionDoc,
    );
    const filteredItsHistory = this.filterRecordsToSessionWindow(
      itsHistoryRaw,
      (item) => item?.recordedAt,
      resolvedSessionDoc,
    );
    const filteredMoodSignals = this.filterRecordsToSessionWindow(
      moodSignalsRaw,
      (item) => item?.timestamp,
      resolvedSessionDoc,
    );
    const filteredEventDocs = this.filterRecordsToSessionWindow(
      eventDocsRaw,
      (item) => item?.ts,
      resolvedSessionDoc,
    );

    const workflowEvents = filteredWorkflowEvents.length > 0
      ? filteredWorkflowEvents
      : this.buildWorkflowFallback(filteredTrackingData, filteredEventDocs);
    const itsHistory = filteredItsHistory.length > 0
      ? filteredItsHistory
      : this.buildScoreFallback(filteredTrackingData);
    const moodSignals = filteredMoodSignals.length > 0
      ? filteredMoodSignals
      : filteredEventDocs
          .filter((event) => event?.snapshot?.safe_signals?.moodSignal)
          .map((event) => ({
            moodSignal: event.snapshot.safe_signals.moodSignal,
            timestamp: event.ts || Date.now(),
          }));

    return {
      workflowEvents,
      itsHistory,
      moodSignals,
      trackingData: filteredTrackingData,
      eventDocs: filteredEventDocs,
      sessionDoc: resolvedSessionDoc,
    };
  }

  buildPrompt(employeeId, sessionId, workflowEvents, itsHistory, moodSignals, trackingData = []) {
    const timelineText = workflowEvents
      .slice(-200)
      .map((event) => {
        const at = new Date(event.timestamp || Date.now()).toISOString();
        const indicators = Array.isArray(event.riskIndicators) ? event.riskIndicators.join(", ") : "";
        return `[${at}] workflow=${event.detectedWorkflow || "unknown"} indicators=${indicators}`;
      })
      .join("\\n");

    const scoreText = itsHistory
      .slice(-200)
      .map((score) => {
        const at = new Date(score.recordedAt || Date.now()).toISOString();
        const triggers = Array.isArray(score.triggers) ? score.triggers.join(", ") : "";
        return `[${at}] its=${Number(score.itsScore || 0).toFixed(3)} triggers=${triggers}`;
      })
      .join("\\n");

    const moodText = JSON.stringify(moodSignals.slice(-30));
    const latestTracking = Array.isArray(trackingData) && trackingData.length
      ? trackingData[trackingData.length - 1]
      : null;
    const latestScore = Array.isArray(itsHistory) && itsHistory.length
      ? itsHistory[itsHistory.length - 1]
      : null;
    const headPoseBoost = latestTracking?.mlResults?.headPoseBoost || latestTracking?.headPoseBoost || latestScore?.headPoseBoost || null;
    const headPoseData = latestTracking?.headPoseData || latestScore?.headPoseData || null;
    const headPoseTotal = Number(headPoseBoost?.total || 0);
    const keystrokesPerMinute = Number(
      latestTracking?.metrics?.keystrokes_per_min ??
      latestTracking?.keystrokeDynamics?.typingSpeed ??
      0
    );
    const headPoseNarrative =
      headPoseTotal > 0.1
        ? `Head pose analysis detected sustained downward head posture for ${Number(headPoseData?.sustainedHeadDownSeconds || 0).toFixed(1)} seconds with typing speed of ${keystrokesPerMinute.toFixed(0)} keystrokes per minute. Head pose ITS boost applied: +${headPoseTotal.toFixed(2)} (base: ${Number(headPoseBoost?.layer1 || 0).toFixed(2)}, typing combo: ${Number(headPoseBoost?.layer2 || 0).toFixed(2)}, time escalation: ${Number(headPoseBoost?.layer3 || 0).toFixed(2)}).`
        : "";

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
      headPoseNarrative,
    ].join("\\n");
  }

  buildSummaryMessages(employeeId, sessionId, sessionData) {
    const { workflowEvents, itsHistory, moodSignals, trackingData } = sessionData;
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
          trackingData,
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

    markGroqSuccess();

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

  buildConsentRequiredSummary(employeeId, sessionId, sessionDoc = null) {
    return this.normalizeSummaryRecord(
      {
        employeeId,
        sessionId,
        summaryText:
          "AI summary is unavailable because screen-share and camera consent were not both active for this session.",
        riskHighlights: [],
        timelineEvents: [],
        overallRiskAssessment: "AI summary blocked until consent requirements are satisfied.",
        recommendedAction: "clear",
        generatedAt: new Date(),
        generatedBy: "consent_gate",
      },
      sessionDoc,
    );
  }

  async summarizeSession(employeeId, sessionId, options = {}) {
    try {
      if (Date.now() < groqSummaryBackoffUntil) {
        return this.buildRateLimitedSummary();
      }

      const sessionData = await this.loadSessionData(employeeId, sessionId, options.sessionDoc);
      const consentSatisfied = await this.hasAiConsentForSession(
        employeeId,
        sessionData.sessionDoc || options.sessionDoc || null,
      );
      if (!consentSatisfied) {
        const result = this.buildConsentRequiredSummary(
          employeeId,
          sessionId,
          sessionData.sessionDoc || options.sessionDoc || null,
        );
        return options.persist
          ? this.persistSessionSummary(employeeId, sessionId, result, sessionData.sessionDoc, sessionData)
          : result;
      }
      const { workflowEvents, itsHistory, trackingData } = sessionData;
      if (
        workflowEvents.length === 0 &&
        itsHistory.length === 0 &&
        trackingData.length === 0
      ) {
        return {
          employeeId,
          sessionId,
          summaryText: "Session is just starting. Summary will appear after tracking data is collected.",
          riskHighlights: [],
          timelineEvents: [],
          overallRiskAssessment: "No evidence captured yet.",
          recommendedAction: "clear",
          generatedAt: new Date(),
          generatedBy: "fallback",
        };
      }
      if ((workflowEvents.length > 0 || itsHistory.length > 0 || trackingData.length > 0) && !process.env.GROQ_API_KEY) {
        const result = this.buildFallbackSummary(
          employeeId,
          sessionId,
          workflowEvents,
          itsHistory,
          trackingData,
        );
        return options.persist
          ? this.persistSessionSummary(employeeId, sessionId, result, sessionData.sessionDoc, sessionData)
          : result;
      }
      const messages = this.buildSummaryMessages(employeeId, sessionId, sessionData);
      const content = await this.callGroqWithRetry(messages);

      try {
        const parsed = JSON.parse(content);
        const result = (
          /insufficient data/i.test(String(parsed.summaryText || "")) &&
          (!Array.isArray(parsed.timelineEvents) || parsed.timelineEvents.length === 0) &&
          (workflowEvents.length > 0 || itsHistory.length > 0 || trackingData.length > 0)
        )
          ? this.buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory, trackingData)
          : {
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
        return options.persist
          ? this.persistSessionSummary(employeeId, sessionId, result, sessionData.sessionDoc, sessionData)
          : result;
      } catch {
        if (!String(content).trim()) {
          return this.buildFallback("AI returned empty response");
        }

        if (!parseSummaryJson(content)) {
          const result = {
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
          return options.persist
            ? this.persistSessionSummary(employeeId, sessionId, result, sessionData.sessionDoc, sessionData)
            : result;
        }

        const result = this.buildFallbackSummary(employeeId, sessionId, workflowEvents, itsHistory, trackingData);
        return options.persist
          ? this.persistSessionSummary(employeeId, sessionId, result, sessionData.sessionDoc, sessionData)
          : result;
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

  async getOrCreateHistoricalSummary(employeeId, sessionDoc) {
    const sessionId = this.normalizeSessionIdentifier(sessionDoc?.sessionId || sessionDoc?._id);
    if (!sessionId) {
      return null;
    }

    const stored = await this.findStoredSummary(employeeId, sessionId);
    if (stored) {
      return stored;
    }

    return this.summarizeSession(employeeId, sessionId, {
      persist: true,
      sessionDoc,
    });
  }

  async listHistoricalSummaries(employeeId, limit = 5) {
    await this.dataSyncService.setupEmployeeDBConnection();
    this.Session = this.getSessionModel();
    const sessions = await this.Session.find({
      employeeId,
      status: { $in: ["ended", "terminated", "expired"] },
    })
      .sort({ endTime: -1, startTime: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    const summaries = [];
    for (const session of sessions) {
      const summary = await this.getOrCreateHistoricalSummary(employeeId, session);
      if (summary) {
        summaries.push(this.normalizeSummaryRecord(summary, session));
      }
    }

    return summaries;
  }
}

export default SessionSummarizerService;
