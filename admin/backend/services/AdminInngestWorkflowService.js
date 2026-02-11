import AuditService from "./AuditService.js";

class AdminInngestWorkflowService {
  constructor() {
    this.enabled =
      (process.env.ENABLE_INNGEST_AUTOMATION || "true").toLowerCase() ===
      "true";
    this.inngest = null;
    this.inngestReady = false;
    this.auditService = new AuditService();
    this.threshold = Number(process.env.AUTOMATION_RISK_THRESHOLD || 0.8);
  }

  async ensureInngest() {
    if (this.inngestReady) return;
    this.inngestReady = true;
    try {
      const mod = await import("inngest");
      const Inngest = mod?.Inngest;
      if (!Inngest) return;
      this.inngest = new Inngest({
        id: process.env.INNGEST_APP_ID || "adminview-admin-backend",
      });
    } catch {
      this.inngest = null;
    }
  }

  async emit(name, data) {
    if (!this.enabled) return;
    await this.ensureInngest();
    if (!this.inngest) return;
    try {
      await this.inngest.send({ name, data });
    } catch {
      // non-fatal
    }
  }

  async onRiskScoreUpdated({ event, risk, createdCase }) {
    if (!this.enabled) return;
    await this.emit("risk.score.updated", {
      eventId: event?.event_id,
      userId: event?.user_id,
      orgId: event?.org_id,
      score: risk?.score,
      severity: createdCase?.severity,
      caseId: createdCase?.caseId,
    });

    if ((risk?.score || 0) >= this.threshold) {
      await this.auditService.log({
        action: "workflow_high_risk_escalation",
        actorId: "system",
        actorRole: "system",
        resourceType: "case",
        resourceId: createdCase?.caseId || event?.event_id,
        payload: {
          score: risk?.score || 0,
          threshold: this.threshold,
        },
      });
    }
  }

  async onTerminalViolation(payload) {
    if (!this.enabled) return;
    await this.emit("terminal.policy.violation", payload);
    await this.auditService.log({
      action: "workflow_terminal_violation",
      actorId: "system",
      actorRole: "system",
      resourceType: "event",
      resourceId: payload?.eventId || "terminal-violation",
      payload,
    });
  }
}

export default AdminInngestWorkflowService;
