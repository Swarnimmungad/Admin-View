import express from "express";
import mongoose from "mongoose";
import { GoogleGenerativeAI } from "@google/generative-ai";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

const normalizeMessages = (messages) =>
  (Array.isArray(messages) ? messages : [])
    .filter((m) => m && typeof m.content === "string")
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || ""),
    }));

router.post("/chat", adminAuthMiddleware, async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: "GEMINI_API_KEY is not configured",
      });
    }

    const incomingMessages = normalizeMessages(req.body?.messages);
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

    const [employees, recentAlerts, recentForecasts, recentClusters, recentDrift, workflowContext] =
      await Promise.all([
        db
          .collection("employees")
          .find({})
          .project({ employeeId: 1, name: 1, itsScore: 1 })
          .limit(20)
          .toArray(),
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

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-1.5-flash",
      systemInstruction: systemPrompt,
    });

    const history = incomingMessages.slice(0, -1).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
    const lastMessage = incomingMessages[incomingMessages.length - 1].content;
    const chat = model.startChat({ history });
    const result = await chat.sendMessage(lastMessage);

    return res.json({
      success: true,
      reply: result.response.text(),
    });
  } catch (error) {
    logger.error("admin_ai_assistant_chat_failed", { error: error.message });
    return res.status(500).json({
      success: false,
      error: "Failed to generate assistant response",
      details: error.message,
    });
  }
});

export default router;
