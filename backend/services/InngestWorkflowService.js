import { logger } from "../utils/logger.js";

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
      if (!global.adminKafkaService) return;
      await global.adminKafkaService.publishActivity({
        type: "ai_behavior_summary_requested",
        payload: {
          orgId: payload?.orgId || "default",
          window: "last_30m",
          note:
            "Generate admin investigation narrative from sanitized signals only (no raw clipboard content or file paths).",
          requestedAt: payload?.requestedAt || new Date().toISOString(),
        },
        timestamp: new Date().toISOString(),
      });
    });
  }

  async emit(name, data = {}) {
    if (!this.enabled) return;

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
