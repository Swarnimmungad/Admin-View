import { groqComplete } from "./groqClient.js";

class GroqSummaryService {
  sanitizeCasePayload(caseItem, events = []) {
    return {
      caseId: caseItem?.caseId,
      severity: caseItem?.severity,
      score: caseItem?.score,
      status: caseItem?.status,
      reasons: Array.isArray(caseItem?.reasons) ? caseItem.reasons : [],
      eventCount: events.length,
      eventTimeline: events.slice(-20).map((event) => ({
        ts: event?.ts,
        event_type: event?.event_type,
        severity: event?.severity,
        app_name: event?.app_name,
        window_title: event?.window_title,
        rule_signals: Array.isArray(event?.rule_signals)
          ? event.rule_signals.map((rule) => ({ code: rule.code, severity: rule.severity }))
          : [],
      })),
    };
  }

  async summarizeCase(caseItem, events = []) {
    const payload = this.sanitizeCasePayload(caseItem, events);
    const systemPrompt =
      "You are an SOC analyst assistant for a privacy-first insider threat platform. Use only provided sanitized metadata and return strict JSON.";
    const userPrompt = [
      'Return only JSON with keys "summary", "topReasons", "timelineNarrative".',
      JSON.stringify(payload),
    ].join("\n");

    const raw = await groqComplete(systemPrompt, userPrompt, 800);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(
        String(raw)
          .replace(/^```json\s*/im, "")
          .replace(/^```\s*/im, "")
          .replace(/```\s*$/im, "")
          .trim()
      );
      return {
        summary: parsed?.summary || "",
        topReasons: Array.isArray(parsed?.topReasons) ? parsed.topReasons : [],
        timelineNarrative: parsed?.timelineNarrative || "",
      };
    } catch {
      return null;
    }
  }
}

export default GroqSummaryService;
