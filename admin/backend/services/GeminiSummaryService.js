class GeminiSummaryService {
  constructor() {
    this.apiKey = process.env.GEMINI_API_KEY || "";
    this.model =
      process.env.GEMINI_MODEL || "gemini-1.5-flash";
    this.enabled =
      (process.env.ENABLE_GEMINI_SUMMARY || "true").toLowerCase() === "true";
  }

  isReady() {
    return this.enabled && Boolean(this.apiKey);
  }

  sanitizeCasePayload(caseItem, events = []) {
    return {
      caseId: caseItem?.caseId,
      severity: caseItem?.severity,
      score: caseItem?.score,
      status: caseItem?.status,
      reasons: Array.isArray(caseItem?.reasons) ? caseItem.reasons : [],
      eventCount: events.length,
      eventTimeline: events.slice(-20).map((e) => ({
        ts: e?.ts,
        event_type: e?.event_type,
        severity: e?.severity,
        app_name: e?.app_name,
        window_title: e?.window_title,
        rule_signals: Array.isArray(e?.rule_signals)
          ? e.rule_signals.map((r) => ({ code: r.code, severity: r.severity }))
          : [],
      })),
    };
  }

  async summarizeCase(caseItem, events = []) {
    if (!this.isReady()) {
      return null;
    }

    const payload = this.sanitizeCasePayload(caseItem, events);
    const prompt = [
      "You are an SOC analyst assistant for a privacy-first insider threat platform.",
      "Provide strict JSON with keys: summary, topReasons (array up to 5), timelineNarrative.",
      "Do not include markdown or code fences.",
      "Use only provided sanitized metadata.",
      JSON.stringify(payload),
    ].join("\n");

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
      return null;
    }

    const data = await response.json();
    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      "";
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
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

export default GeminiSummaryService;
