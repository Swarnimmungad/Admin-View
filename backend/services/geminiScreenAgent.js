import { GoogleGenerativeAI } from "@google/generative-ai";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash";
const apiKey = process.env.GEMINI_API_KEY || "";
const genAI = apiKey ? new GoogleGenerativeAI(apiKey) : null;

const stripFence = (text = "") =>
  String(text)
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

export async function analyzeScreenWithGemini(
  frameBase64,
  mimeType = "image/jpeg",
  recentWorkflowContext = [],
  employeeRole = ""
) {
  if (!genAI || !frameBase64) return null;

  try {
    const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });
    const contextSummary = recentWorkflowContext.length
      ? `Recent workflow path: ${recentWorkflowContext.slice(-5).join(" -> ")}`
      : "No prior workflow context for this session.";
    const roleContext = employeeRole
      ? `Employee role context: ${employeeRole}. Adjust expectations accordingly.`
      : "";

    const prompt = `You are a security behavioral analyst for an insider threat detection system.
Analyze this employee screen capture and return ONLY a valid JSON object.

${contextSummary}
${roleContext}

Return this exact JSON structure:
{
  "detectedWorkflow": "<one of: file_transfer | browser_banking | code_execution | document_editing | communication | system_settings | unauthorized_software | data_exfiltration | idle | other>",
  "riskIndicators": ["<string describing concern>"],
  "confidenceScore": <0.0 to 1.0>,
  "frameDescription": "<one sentence, no personal identifiers>",
  "pathContinuity": "<one sentence describing connection to recent path>"
}

STRICT PRIVACY RULES:
- Do NOT read or report passwords, PINs, or credentials
- Do NOT identify or name any person
- Do NOT extract personal data
- riskIndicators should be [] if nothing suspicious
- If screen is unreadable, return idle with confidence 0.1`;

    const result = await model.generateContent([
      prompt,
      {
        inlineData: { data: frameBase64, mimeType },
      },
    ]);

    const raw = result?.response?.text?.() || "";
    const parsed = JSON.parse(stripFence(raw));
    return {
      detectedWorkflow: parsed?.detectedWorkflow || "other",
      riskIndicators: Array.isArray(parsed?.riskIndicators)
        ? parsed.riskIndicators.filter(Boolean).slice(0, 10)
        : [],
      confidenceScore: Number(parsed?.confidenceScore || 0),
      frameDescription: parsed?.frameDescription || "",
      pathContinuity: parsed?.pathContinuity || "",
    };
  } catch {
    return null;
  }
}
