import express from "express";
import Groq from "groq-sdk";
import mongoose from "mongoose";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { logger } from "../utils/logger.js";
import DataSyncService from "../services/DataSync.js";
import { markGroqSuccess } from "../services/providerHealth.js";

const router = express.Router();
const dataSyncService = new DataSyncService();
const getGroqClient = () =>
  new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });

const GROQ_BACKOFF_MS = Number(
  process.env.GROQ_BACKOFF_MS || 3 * 60 * 60 * 1000,
);
let groqBackoffUntil = 0;

const isGroqRateLimitError = (error) =>
  error?.status === 429 ||
  error?.code === "rate_limit_exceeded" ||
  /rate limit|too many requests|quota/i.test(String(error?.message || ""));

const normalizeMessages = (messages) =>
  (Array.isArray(messages) ? messages : [])
    .filter((m) => m && typeof m.content === "string")
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || ""),
    }));

const waitForEmployeeModels = async () => {
  while (!dataSyncService.employeeModels.Employee) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return dataSyncService.employeeModels;
};

router.post("/chat", adminAuthMiddleware, async (req, res) => {
  try {
    if (Date.now() < groqBackoffUntil) {
      return res.json({
        message:
          "AI Assistant is temporarily unavailable right now. Please try again after a few hours.",
        rateLimited: true,
        cooldownActive: true,
      });
    }

    const fallbackMessage =
      typeof req.body?.message === "string" && req.body.message.trim()
        ? [{ role: "user", content: req.body.message.trim() }]
        : [];
    const incomingMessages = normalizeMessages(req.body?.messages).length
      ? normalizeMessages(req.body?.messages)
      : fallbackMessage;
    const contextEmployeeId = req.body?.contextEmployeeId;
    const adminEmail = req.admin?.email || "unknown-admin";
    const threshold = Number.parseFloat(process.env.ITS_THRESHOLD ?? "0.7");

    if (!incomingMessages.length) {
      return res.status(400).json({
        success: false,
        error: "messages array is required",
      });
    }

    const db = mongoose.connection.db;
    if (!db) {
      return res.status(503).json({
        success: false,
        error: "database not connected",
      });
    }

    const employeeModels = await waitForEmployeeModels();
    const EmployeeModel = employeeModels.Employee;

    const [employees, recentAlerts, recentForecasts, recentClusters, recentDrift, workflowContext] =
      await Promise.all([
        EmployeeModel.find({})
          .select("employeeId name email itsScore riskLevel status")
          .sort({ "itsScore.current": -1, lastActivity: -1 })
          .limit(20)
          .lean(),
        db.collection("admin_notifications").find({ read: false }).sort({ createdAt: -1 }).limit(10).toArray(),
        db
          .collection("admin_notifications")
          .find({ type: "forecast_alert", read: false })
          .sort({ createdAt: -1 })
          .limit(5)
          .toArray(),
        db.collection("admin_notifications").find({ type: "anomaly_cluster" }).sort({ createdAt: -1 }).limit(3).toArray(),
        db.collection("admin_notifications").find({ type: "drift_detected" }).sort({ createdAt: -1 }).limit(5).toArray(),
        contextEmployeeId
          ? db.collection("workflow_events").find({ employeeId: contextEmployeeId }).sort({ timestamp: -1 }).limit(10).toArray()
          : [],
      ]);

    const systemPrompt = `You are the Admin View AI Security Assistant with live access to all platform data.

## Platform Architecture
- Employee Frontend (8080): login, consent, tracking, screen capture, camera/mood
- Admin Frontend (8081): dashboards, analytics, assistant
- Employee Backend (5000): auth, consent, Kafka, ML scoring
- Admin Backend (5001): analytics, remote actions, AI features
- ML Model (8000): ITS scores 0.0-1.0, breach threshold: ${threshold}
- Desktop Agent (17777): process telemetry, terminal detection

## ITS Score Guide
- 0.0-0.4: Normal baseline
- 0.41-0.6: Elevated monitor
- 0.61-${threshold}: High risk
- >${threshold}-1.0: Critical breach

## Admin Capabilities
- Lock Screen / Shutdown / Send Alert
- Auto-lock triggers after sustained breach; unlock key sent to admin email (${adminEmail})
- Predictive forecasting every 15 minutes
- Anomaly clustering every 10 minutes
- Session replay summarizer available

## Live System State
Employees (recent): ${JSON.stringify(employees)}
Unread Alerts: ${JSON.stringify(recentAlerts)}
Active Forecasts: ${JSON.stringify(recentForecasts)}
Recent Clusters: ${JSON.stringify(recentClusters)}
Drift Detections: ${JSON.stringify(recentDrift)}
Context Employee Workflow: ${JSON.stringify(workflowContext)}

## Behavior Rules
- Be concise and action-oriented
- Recommend action for critical ITS scores
- Cite employee IDs and scores from live data when relevant
- Never speculate about intent
- If data is absent, say so clearly`;

    const completion = await getGroqClient().chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        ...incomingMessages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      ],
      max_tokens: 1000,
      temperature: 0.7,
    });

    const reply = completion.choices[0]?.message?.content;
    if (!reply) {
      return res.json({
        message: "AI returned an empty response. Please try again.",
        success: true,
      });
    }

    markGroqSuccess();

    return res.json({
      success: true,
      reply,
      message: reply,
    });
  } catch (error) {
    logger.error("admin_ai_assistant_chat_failed", { error: error.message });
    if (isGroqRateLimitError(error)) {
      groqBackoffUntil = Date.now() + GROQ_BACKOFF_MS;
      return res.json({
        message:
          "AI Assistant is temporarily unavailable right now. Please try again after a few hours.",
        rateLimited: true,
        cooldownActive: true,
      });
    }
    return res.json({
      message: "AI assistant temporarily unavailable. Check GROQ_API_KEY.",
      groqUnavailable: true,
    });
  }
});

export default router;
