import Case from "../models/Case.js";

const toSeverity = (score) => {
  if (score >= 0.9) return "critical";
  if (score >= 0.7) return "high";
  if (score >= 0.5) return "medium";
  return "low";
};

class CaseService {
  async upsertCase({ event, risk, config }) {
    const thresholds = config?.alerts?.score_thresholds || {
      low: 0.2,
      med: 0.5,
      high: 0.7,
      critical: 0.9,
    };

    const criticalRule = (event.rule_signals || []).some(
      (s) => s.severity === "critical"
    );
    const shouldCreate =
      risk.score >= thresholds.med || criticalRule;

    if (!shouldCreate) return null;

    const dedupeWindowMinutes = config?.alerts?.dedupe_window_minutes || 60;
    const since = new Date(Date.now() - dedupeWindowMinutes * 60 * 1000);
    const dedupeKey = `${event.user_id}:${event.device_id}`;

    const existing = await Case.findOne({
      dedupeKey,
      createdAt: { $gte: since },
      status: { $ne: "closed" },
    });

    if (existing) {
      existing.score = Math.max(existing.score || 0, risk.score);
      existing.severity = toSeverity(existing.score);
      existing.events = Array.from(
        new Set([...(existing.events || []), event.event_id])
      );
      if (event.snapshot?.artifact_id) {
        existing.evidence = Array.from(
          new Set([...(existing.evidence || []), event.snapshot.artifact_id])
        );
      }
      if (risk.reasons?.length) {
        existing.reasons = Array.from(
          new Set([...(existing.reasons || []), ...risk.reasons])
        );
      }
      await existing.save();
      return existing;
    }

    const caseId = `case_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    return Case.create({
      caseId,
      org_id: event.org_id,
      user_id: event.user_id,
      device_id: event.device_id,
      status: "open",
      severity: toSeverity(risk.score),
      score: risk.score,
      reasons: risk.reasons || [],
      events: [event.event_id],
      evidence: event.snapshot?.artifact_id ? [event.snapshot.artifact_id] : [],
      dedupeKey,
    });
  }
}

export default CaseService;
