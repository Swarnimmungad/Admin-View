import { logger } from "../utils/logger.js";
import AgentTelemetry from "../models/AgentTelemetry.js";
import Session from "../models/Session.js";
import AdminNotification from "../models/AdminNotification.js";
import { forecastEmployeeRisk } from "./riskForecaster.js";
import { securityLog } from "../utils/securityLogger.js";
import { detectAnomalyClusters } from "./anomalyClustering.js";
import { groqComplete } from "./groqClient.js";
import {
  sendClusterAlertEmail,
  sendDriftAlertEmail,
  sendForecastAlertEmail,
  sendMoodAnomalyEmail,
} from "./extendedAlertEmailService.js";

const terminalViolationLastFired = new Map();
const TERMINAL_VIOLATION_DEBOUNCE_MS = 30000;
const policyViolationLastFired = new Map();
const POLICY_VIOLATION_DEBOUNCE_MS = 60000;
const _recentlyProcessed = new Set();

class InngestWorkflowService {
  constructor() {
    this.enabled =
      (process.env.ENABLE_INNGEST_AUTOMATION || "true").toLowerCase() ===
      "true";
    this.riskThreshold = Number(process.env.AUTOMATION_RISK_THRESHOLD || 0.8);
    this.inngest = null;
    this.inngestReady = false;
    this.handlers = new Map();
    this.registerHandlers();
  }

  async ensureInngest() {
    if (this.inngestReady) return;
    this.inngestReady = true;
    try {
      const mod = await import("inngest");
      const Inngest = mod?.Inngest;
      if (!Inngest) return;
      this.inngest = new Inngest({
        id: process.env.INNGEST_APP_ID || "adminview-employee-backend",
      });
    } catch {
      this.inngest = null;
    }
  }

  registerHandlers() {
    this.handlers.set("consent.enabled", async (payload) => {
      logger.info("workflow_event_consent_enabled", {
        employeeId: payload?.employeeId,
      });
    });

    this.handlers.set("behavior.metrics.ingested", async (payload) => {
      if (payload?.terminalDetected) {
        await this.emit("terminal.policy.violation", payload);
      }
    });

    this.handlers.set("policy.violation.detected", async (payload) => {
      await this.emit("terminal.policy.violation", {
        employeeId: payload?.employeeId,
        sessionId: payload?.sessionId,
        activeWindowTitle: payload?.violationType || "policy_violation",
      });
      if (global.adminKafkaService) {
        await global.adminKafkaService.publishActivity({
          type: "security_policy_violation",
          payload,
          timestamp: new Date().toISOString(),
        });
      }
    });

    this.handlers.set("risk.score.updated", async (payload) => {
      const score = Number(payload?.itsScore || 0);
      if (!Number.isFinite(score) || score < this.riskThreshold) return;
      await this.emit("behavior.summary.requested", {
        orgId: payload?.orgId || "default",
        employeeId: payload?.employeeId,
        sessionId: payload?.sessionId,
        requestedAt: new Date().toISOString(),
      });
      if (global.adminKafkaService) {
        await global.adminKafkaService.publishActivity({
          type: "workflow_risk_escalation",
          payload: {
            employeeId: payload.employeeId,
            sessionId: payload.sessionId,
            score,
            riskLevel: payload.riskLevel,
            reason: "threshold_exceeded",
          },
          timestamp: new Date().toISOString(),
        });
      }
    });

    this.handlers.set("terminal.policy.violation", async (payload) => {
      const key = `${payload?.employeeId}-terminal-${Math.floor(Date.now() / 30000)}`;
      if (_recentlyProcessed.has(key)) {
        return { skipped: true, reason: "duplicate within 30s window" };
      }
      _recentlyProcessed.add(key);
      setTimeout(() => _recentlyProcessed.delete(key), 35000);

      if (global.adminKafkaService) {
        await global.adminKafkaService.publishActivity({
          type: "terminal_policy_violation",
          payload: {
            employeeId: payload.employeeId,
            sessionId: payload.sessionId,
            activeWindowTitle: payload.activeWindowTitle,
          },
          timestamp: new Date().toISOString(),
        });
      }
    });

    this.handlers.set("daily.summary.requested", async (payload) => {
      if (!global.adminKafkaService) return;
      await global.adminKafkaService.publishActivity({
        type: "daily_risk_summary_requested",
        payload: {
          orgId: payload?.orgId || "default",
          requestedAt: new Date().toISOString(),
        },
        timestamp: new Date().toISOString(),
      });
    });

    this.handlers.set("behavior.summary.requested", async (payload) => {
      const employeeId = payload?.employeeId;
      if (!employeeId) return;
      const since = new Date(Date.now() - 30 * 60 * 1000);
      const events = await AgentTelemetry.find({
        employeeId,
        timestamp: { $gte: since },
      })
        .sort({ timestamp: -1 })
        .limit(200)
        .lean();

      const safeSignals = events.map((evt) => ({
        eventType: evt.eventType,
        ts: evt.timestamp,
        payload: {
          risk_level: evt?.payload?.risk_level || null,
          app_name: evt?.payload?.process_name || evt?.payload?.to || null,
          directory_class: evt?.payload?.directory_class || null,
          path_hash: evt?.payload?.path_hash || null,
          clipboard: evt?.payload?.clipboard
            ? {
                classification: evt.payload.clipboard.classification,
                hash: evt.payload.clipboard.hash,
                length: evt.payload.clipboard.length,
              }
            : null,
          camera: evt?.payload?.face_count !== undefined
            ? {
                face_count: evt.payload.face_count,
                phone_detected: evt.payload.phone_detected,
                head_pose: evt.payload.head_pose,
                eye_gaze_direction: evt.payload.eye_gaze_direction,
              }
            : null,
        },
      }));

      const summary = await this.generateBehaviorSummary(safeSignals);
      await Session.updateOne(
        { employeeId, status: "active" },
        {
          $push: {
            notes: {
              timestamp: new Date(),
              type: "reminder",
              note: `Investigation Note: ${summary.summary}`,
            },
          },
        }
      );

      if (!global.adminKafkaService) return;
      await global.adminKafkaService.publishActivity({
        type: "ai_behavior_summary_requested",
        payload: {
          orgId: payload?.orgId || "default",
          employeeId,
          sessionId: payload?.sessionId || "",
          window: "last_30m",
          requestedAt: payload?.requestedAt || new Date().toISOString(),
          summary,
        },
        timestamp: new Date().toISOString(),
      });
    });

    this.handlers.set("risk.forecast.requested", async () => {
      const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
      const activeEmployeeIds = await Session.distinct("employeeId", {
        lastHeartbeat: { $gte: cutoff },
      });
      const alertProbability = Number(process.env.FORECAST_ALERT_PROBABILITY || 0.75);
      for (const employeeId of activeEmployeeIds) {
        const forecast = await forecastEmployeeRisk(employeeId);
        if (!forecast) continue;
        if (
          Number(forecast.probabilityOfBreach || 0) >= alertProbability &&
          Number(forecast.forecastConfidence || 0) >= 0.5
        ) {
          await AdminNotification.create({
            type: "forecast_alert",
            employeeId,
            data: forecast,
            priority:
              Number(forecast.probabilityOfBreach || 0) >= 0.9 ? "critical" : "high",
          });
          await securityLog({
            level: "WARN",
            category: "FORECAST",
            employeeId,
            message: `Predictive risk alert: ${Math.round(
              Number(forecast.probabilityOfBreach || 0) * 100
            )}% breach probability`,
            metadata: forecast,
          });
          await this.emit("forecast/breach.predicted", forecast);
        }
      }
    });

    this.handlers.set("anomaly.cluster.requested", async () => {
      const clusters = await detectAnomalyClusters();
      for (const cluster of clusters) {
        const priority =
          cluster.severity === "critical"
            ? "critical"
            : cluster.severity === "high"
            ? "high"
            : "medium";
        for (const employeeId of cluster.employeeIds) {
          await AdminNotification.create({
            type: "anomaly_cluster",
            employeeId,
            data: cluster,
            priority,
          });
        }
        await securityLog({
          level: cluster.severity === "critical" ? "CRITICAL" : "WARN",
          category: "ANOMALY",
          employeeId: cluster.employeeIds[0] || "",
          message: `Anomaly cluster detected: ${cluster.clusterType}`,
          metadata: cluster,
        });
        await this.emit("cluster/critical.detected", cluster);
      }
    });

    this.handlers.set("forecast/breach.predicted", async (payload) => {
      await sendForecastAlertEmail(payload || {});
    });

    this.handlers.set("cluster/critical.detected", async (payload) => {
      await sendClusterAlertEmail(payload || {});
    });

    this.handlers.set("drift/significant.detected", async (payload) => {
      await sendDriftAlertEmail(payload || {});
    });

    this.handlers.set("mood/anomaly.detected", async (payload) => {
      await sendMoodAnomalyEmail(payload || {});
    });
  }

  async generateBehaviorSummary(signals = []) {
    const fallback = {
      summary:
        "Activity path shows sanitized behavior telemetry with no raw sensitive content.",
      topReasons: [],
      timelineNarrative: "",
      recommendedAction: "Review timeline and confirm policy compliance.",
    };
    const systemPrompt =
      "You are generating a privacy-safe insider risk investigation note. Return strict JSON only.";
    const userPrompt = [
      "You are generating a privacy-safe insider risk investigation note.",
      "Input contains only sanitized metadata: no raw clipboard, no raw paths, no raw titles.",
      "Return strict JSON with keys: summary, topReasons(array), timelineNarrative, recommendedAction.",
      `Signals: ${JSON.stringify(signals).slice(0, 12000)}`,
    ].join("\n");

    try {
      const text = (await groqComplete(systemPrompt, userPrompt, 500)) || JSON.stringify(fallback);
      const parsed = JSON.parse(text);
      return {
        summary: parsed?.summary || fallback.summary,
        topReasons: Array.isArray(parsed?.topReasons) ? parsed.topReasons.slice(0, 5) : [],
        timelineNarrative: parsed?.timelineNarrative || "",
        recommendedAction: parsed?.recommendedAction || fallback.recommendedAction,
      };
    } catch {
      return fallback;
    }
  }

  async emit(name, data = {}) {
    if (!this.enabled) return;

    const employeeId = data?.employeeId;
    const now = Date.now();

    if (name === "terminal.policy.violation" && employeeId) {
      const lastFired = terminalViolationLastFired.get(employeeId) || 0;
      if (now - lastFired < TERMINAL_VIOLATION_DEBOUNCE_MS) {
        return;
      }
      terminalViolationLastFired.set(employeeId, now);
    }

    if (name === "policy.violation.detected" && employeeId) {
      const lastFired = policyViolationLastFired.get(employeeId) || 0;
      if (now - lastFired < POLICY_VIOLATION_DEBOUNCE_MS) {
        return;
      }
      policyViolationLastFired.set(employeeId, now);
    }

    await this.ensureInngest();

    // Best-effort Inngest event publish (if package is installed and configured).
    if (this.inngest) {
      try {
        await this.inngest.send({
          name,
          data,
        });
      } catch {
        // local handlers still run
      }
    }

    const handler = this.handlers.get(name);
    if (handler) {
      try {
        await handler(data);
      } catch (error) {
        logger.error("workflow_handler_error", {
          event: name,
          error: error?.message || "unknown",
        });
      }
    }
  }
}

export default InngestWorkflowService;
