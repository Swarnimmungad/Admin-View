import Groq from "groq-sdk";
import mongoose from "mongoose";
import NLQueryLog from "../models/NLQueryLog.js";
import { markGroqSuccess } from "./providerHealth.js";

const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY }) : null;

const SCHEMA_CONTEXT = `
MongoDB collections available:
- itsScores: { employeeId, employeeName, itsScoreFinal, itsScoreRaw, phoneBoost, headPoseBoost: { total, layer1, layer2, layer3, rawCombined, ceilingApplied }, dnaBoost, browserExfilBoost, collusionBoost, zeroDayBoost, timestamp, sessionId }
- sessions: { employeeId, employeeName, startTime, endTime, keystrokesPerMinute, typingSpeedWpm, afterHoursFlag, usbInsertionEvents, clipboardCopyCount, terminalOpenFlag, applicationSwitchFreq }
- collusionAlerts: { employeeIds, employeeNames, groupCollusionScore, dominantPattern, timestamp, resolvedByAdmin }
- phoneDetectionLogs: { employeeId, riskLabel, confidenceScore, phoneBoost, headBoost, headPoseData, timestamp }
- auditTrail: { employeeId, triggerScore, sessionId, timestamp, workflowsFired }
- guardModeEvents: { employeeId, eventType, itsScoreAtEvent, timestamp, shutdownTriggered }
- generatedReports: { employeeId, employeeName, sessionId, generatedAt, generatedBy, fileSizeKb }
`;

const ALLOWED_COLLECTIONS = new Set(["itsScores", "sessions", "collusionAlerts", "phoneDetectionLogs", "auditTrail", "guardModeEvents", "generatedReports"]);
const BLOCKED_OPERATORS = new Set(["$where", "$function"]);

function stripCodeFences(value) {
  return String(value || "").replace(/^```json\s*/i, "").replace(/^```/, "").replace(/```$/, "").trim();
}

function containsBlockedOperator(value) {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(containsBlockedOperator);
  return Object.entries(value).some(([key, nested]) => BLOCKED_OPERATORS.has(key) || containsBlockedOperator(nested));
}

async function processHeuristicQuery(question) {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("Database unavailable");
  }

  const q = String(question || "").trim();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  if (/highest\s+its\s+score\s+today/i.test(q)) {
    const rawResults = await db
      .collection("itsScores")
      .find({ timestamp: { $gte: startOfToday } })
      .sort({ itsScoreFinal: -1, timestamp: -1 })
      .limit(1)
      .toArray();

    const top = rawResults[0];
    const answer = top
      ? `${top.employeeName || top.employeeId || "Unknown employee"} has the highest ITS Score today at ${Number(top.itsScoreFinal || 0).toFixed(3)}.`
      : "No ITS score records were found for today, so there is no highest score to report yet.";

    return {
      answer,
      rawResults,
      queryExplanation: "Heuristic fallback: highest ITS score for today",
      resultCount: rawResults.length,
    };
  }

  if (/browser\s+exfiltration\s+risk/i.test(q)) {
    const rawResults = await db
      .collection("itsScores")
      .find({ "browserExfilData.exfilRisk": { $in: ["HIGH", "MEDIUM", "LOW"] } })
      .sort({ timestamp: -1 })
      .limit(20)
      .toArray();

    return {
      answer: rawResults.length
        ? `Found ${rawResults.length} browser-exfiltration-related record(s). Review the raw results for the latest affected employees.`
        : "No browser exfiltration risk records were found.",
      rawResults,
      queryExplanation: "Heuristic fallback: browser exfiltration risk records",
      resultCount: rawResults.length,
    };
  }

  throw new Error("Heuristic fallback unavailable for this question");
}

async function generateQuery(question) {
  if (!groq) throw new Error("Groq unavailable");
  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    temperature: 0.1,
    max_tokens: 900,
    messages: [
      {
        role: "system",
        content: `You are a MongoDB query generator for a security platform. Given a natural language question and a database schema, generate a valid MongoDB aggregation pipeline or find query in JSON format. Today's date is ${new Date().toISOString().slice(0, 10)}. Return ONLY a JSON object with these fields: {"collection": string, "operation": "find" | "aggregate", "query": object or array, "projection": object or null, "limit": number, "explanation": string}. Do not return markdown or any extra text.`,
      },
      { role: "user", content: `${question}\n\n${SCHEMA_CONTEXT}` },
    ],
  });
  markGroqSuccess();
  return JSON.parse(stripCodeFences(completion.choices?.[0]?.message?.content || "{}"));
}

async function answerQuestion(question, rawResults) {
  if (!groq) {
    return rawResults.length ? `Found ${rawResults.length} result(s). Review the raw data table for details.` : "No matching results were found.";
  }
  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    temperature: 0.2,
    max_tokens: 500,
    messages: [
      { role: "system", content: "You are a security analyst assistant. Answer the admin's question using the query results provided. Be concise and precise. Use numbers and names from the data. If results are empty, say so clearly." },
      { role: "user", content: `Question: ${question}\nQuery results: ${JSON.stringify(rawResults, null, 2)}\nAnswer in 3-5 sentences maximum.` },
    ],
  });
  markGroqSuccess();
  return completion.choices?.[0]?.message?.content || "No answer available.";
}

export async function processNLQuery(question, adminId) {
  const executedAt = new Date();
  let queryExplanation = "";
  try {
    let generated;
    try {
      generated = await generateQuery(question);
    } catch (error) {
      if (/Groq unavailable/i.test(String(error?.message || ""))) {
        const fallback = await processHeuristicQuery(question);
        await NLQueryLog.create({ adminId: String(adminId || "unknown"), question, queryExplanation: fallback.queryExplanation, resultCount: fallback.resultCount, executedAt, answeredSuccessfully: true });
        return { question, ...fallback, executedAt };
      }
      throw error;
    }
    queryExplanation = String(generated?.explanation || "Generated security data query");
    const collectionName = String(generated?.collection || "");
    const operation = String(generated?.operation || "");
    const limit = Math.min(100, Math.max(1, Number(generated?.limit || 20)));
    if (!ALLOWED_COLLECTIONS.has(collectionName) || !["find", "aggregate"].includes(operation)) {
      throw new Error("Query not permitted for safety");
    }
    if (containsBlockedOperator(generated?.query) || containsBlockedOperator(generated?.projection)) {
      throw new Error("Query not permitted for safety");
    }
    const db = mongoose.connection.db;
    const collection = db.collection(collectionName);
    let rawResults = [];
    if (operation === "find") {
      rawResults = await collection.find(generated.query || {}).project(generated.projection || {}).limit(limit).toArray();
    } else {
      rawResults = await collection.aggregate(Array.isArray(generated.query) ? generated.query : []).limit(limit).toArray();
    }
    const answer = await answerQuestion(question, rawResults);
    await NLQueryLog.create({ adminId: String(adminId || "unknown"), question, queryExplanation, resultCount: rawResults.length, executedAt, answeredSuccessfully: true });
    return { question, answer, rawResults, queryExplanation, resultCount: rawResults.length, executedAt };
  } catch (error) {
    await NLQueryLog.create({ adminId: String(adminId || "unknown"), question, queryExplanation, resultCount: 0, executedAt, answeredSuccessfully: false });
    if (String(error.message || "").includes("not permitted")) {
      throw error;
    }
    throw new Error(error.message || "Failed to process query");
  }
}

export function getNLQuerySuggestions() {
  return [
    "Which employees worked after midnight this week?",
    "Who has the highest ITS Score today?",
    "Show all USB insertion events in the last 24 hours",
    "Which employees had a DNA mismatch this month?",
    "List all collusion alerts from the last 7 days",
    "Who triggered an automatic shutdown this week?",
    "Show employees with browser exfiltration risk",
    "Which employee had the most clipboard activity today?",
    "How many breaches happened this month?",
    "Show all off-hours logins in the last 3 days",
    "Which employees are in the current collusion group?",
    "Show me the audit trail for employee EMP-2025-001",
  ];
}
