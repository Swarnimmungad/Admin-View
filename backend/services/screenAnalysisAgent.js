import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv"
import WorkflowEvent from "../models/WorkflowEvent.js";
import AdminNotification from "../models/AdminNotification.js";
import { securityLog } from "../utils/securityLogger.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";
dotenv.config();
const apiKey = process.env.GEMINI_API_KEY;
const GEMINI_VISION_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

if (!apiKey || apiKey.length < 20) {
  console.error("[GeminiVision] CRITICAL: GEMINI_API_KEY missing or invalid");
  console.error(
    "[GeminiVision] Check backend/.env - key must start with AIzaSy"
  );
} else {
  console.log("[GeminiVision] API key loaded OK, length:", apiKey.length);
}

const genAI = new GoogleGenerativeAI(apiKey || "");
console.log(`[GeminiVision] Using model: ${GEMINI_VISION_MODEL}`);

async function callGeminiVision(prompt, imageBase64) {
  try {
    const model = genAI.getGenerativeModel({ model: GEMINI_VISION_MODEL });
    const result = await model.generateContent([
      prompt,
      {
        inlineData: {
          mimeType: "image/jpeg",
          data: imageBase64,
        },
      },
    ]);

    return result.response.text() ?? null;
  } catch (error) {
    console.warn("[GeminiVision] Call failed silently:", error.message);
    return null;
  }
}

function parseGeminiJson(raw) {
  try {
    const clean = String(raw)
      .replace(/^```json\s*/im, "")
      .replace(/^```\s*/im, "")
      .replace(/```\s*$/im, "")
      .trim();
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

const lastAnalysisTime = new Map();
const lastFrameHash = new Map();

function getAdaptiveIntervalMs(itsScore) {
  if (itsScore > getBreachThreshold()) return 30000;
  if (itsScore < 0.4) return 120000;
  return 60000;
}

function computeFrameHash(base64) {
  let hash = 0;
  for (let index = 0; index < base64.length; index += 100) {
    hash = (hash * 31 + base64.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function hasScreenChangedEnough(employeeId, currentHash) {
  const previousHash = lastFrameHash.get(employeeId);
  if (!previousHash) return true;
  const diff = Math.abs(currentHash - previousHash);
  return diff > previousHash * 0.15;
}

export async function analyzeScreenFrame(
  employeeId,
  sessionId,
  frameBase64,
  currentItsScore,
  recentWorkflowContext
) {
  if (!employeeId || !sessionId || !frameBase64) return null;

  const now = Date.now();
  const intervalMs = getAdaptiveIntervalMs(Number(currentItsScore || 0));
  const previousRun = lastAnalysisTime.get(employeeId) || 0;
  if (now - previousRun < intervalMs) return null;

  const frameHash = computeFrameHash(frameBase64);
  if (!hasScreenChangedEnough(employeeId, frameHash)) return null;

  lastAnalysisTime.set(employeeId, now);
  lastFrameHash.set(employeeId, frameHash);

  const threshold = getBreachThreshold();
  const contextText =
    Array.isArray(recentWorkflowContext) && recentWorkflowContext.length > 0
      ? `Recent activity path: ${recentWorkflowContext.slice(-5).join(" -> ")}`
      : "No prior activity context.";

  const prompt = `You are a security analyst reviewing employee screen activity.
Analyze this screen image and return ONLY valid JSON.

${contextText}
Current risk score: ${Number(currentItsScore || 0).toFixed(2)} (threshold: ${threshold})

Return exactly this JSON structure:
{
  "detectedWorkflow": "<file_transfer|browser_banking|code_execution|document_editing|communication|system_settings|unauthorized_software|data_exfiltration|idle|other>",
  "riskIndicators": ["<describe concern briefly>"],
  "confidenceScore": <0.0 to 1.0>,
  "frameDescription": "<one sentence, no names, no passwords, no personal data>"
}

PRIVACY RULES:
- Do NOT read or repeat passwords, credentials, or PINs
- Do NOT identify any person
- Do NOT extract personal messages, account numbers, or private data
- If riskIndicators is empty array, that is valid
- If screen is blank, locked, or unreadable: {"detectedWorkflow":"idle","riskIndicators":[],"confidenceScore":0.1,"frameDescription":"Screen is inactive or blank"}`;

  const raw = await callGeminiVision(prompt, frameBase64);
  if (!raw) return null;

  const result = parseGeminiJson(raw);
  if (!result) return null;

  const normalized = {
    detectedWorkflow: result.detectedWorkflow || "other",
    riskIndicators: Array.isArray(result.riskIndicators) ? result.riskIndicators.filter(Boolean).slice(0, 10) : [],
    confidenceScore: Math.max(0, Math.min(1, Number(result.confidenceScore || 0))),
    frameDescription: result.frameDescription || "",
  };

  await WorkflowEvent.create({
    employeeId,
    sessionId,
    timestamp: now,
    detectedWorkflow: normalized.detectedWorkflow,
    riskIndicators: normalized.riskIndicators,
    confidenceScore: normalized.confidenceScore,
    frameDescription: normalized.frameDescription,
  });

  if (normalized.riskIndicators.length > 0 && normalized.confidenceScore >= 0.7) {
    await AdminNotification.create({
      type: "screen_risk",
      employeeId,
      data: { ...normalized, sessionId, timestamp: now },
      priority: normalized.confidenceScore >= 0.9 ? "critical" : "high",
    });

    if (global.workflowService) {
      void global.workflowService.emit("screen/risk.detected", {
        employeeId,
        sessionId,
        ...normalized,
      });
    }

    await securityLog({
      level: "WARN",
      category: "SCREEN_ANALYSIS",
      employeeId,
      message: `Screen risk: ${normalized.riskIndicators.join(", ")}`,
      metadata: {
        workflow: normalized.detectedWorkflow,
        confidence: normalized.confidenceScore,
      },
    });
  }

  return normalized;
}
