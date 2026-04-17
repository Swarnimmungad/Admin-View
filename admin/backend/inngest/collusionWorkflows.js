import { randomUUID } from "crypto";
import Groq from "groq-sdk";
import mongoose from "mongoose";
import AIGuardConfig from "../models/AIGuardConfig.js";
import BehavioralGraph from "../models/BehavioralGraph.js";
import CollusionAlert from "../models/CollusionAlert.js";
import ITSScore from "../models/ITSScore.js";
import DataSyncService from "../services/DataSync.js";

const dataSyncService = new DataSyncService();
const groqClient = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

async function ensureEmployeeModels() {
  await dataSyncService.setupEmployeeDBConnection();
  return dataSyncService.employeeModels;
}

async function buildNarrative(prompt) {
  if (!groqClient) {
    return "AI narrative unavailable because the Groq API key is not configured.";
  }

  try {
    const completion = await groqClient.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0.2,
      max_tokens: 260,
      messages: [
        {
          role: "system",
          content: "You write concise insider-threat incident reports for security managers. Reply with plain text only.",
        },
        { role: "user", content: prompt },
      ],
    });

    return String(completion.choices?.[0]?.message?.content || "AI narrative unavailable.").trim();
  } catch (error) {
    return `AI narrative unavailable: ${error.message}`;
  }
}

async function sendCollusionEmail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) {
    return { ok: false, skipped: true };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL || "AdminView <onboarding@resend.dev>",
      to: [to],
      subject,
      html,
    }),
  });

  return { ok: response.ok, status: response.status };
}

async function loadEmployeeContext(employeeIds) {
  const models = await ensureEmployeeModels();
  const Employee = models.Employee;
  const Session = models.Session;
  const employees = Employee
    ? await Employee.find({ employeeId: { $in: employeeIds } }).select("employeeId name").lean()
    : [];
  const sessions = Session
    ? await Session.find({ employeeId: { $in: employeeIds }, status: "active" })
        .sort({ lastHeartbeat: -1, startTime: -1 })
        .lean()
    : [];

  const employeeById = Object.fromEntries(employees.map((employee) => [employee.employeeId, employee]));
  const sessionById = {};
  for (const session of sessions) {
    if (!session?.employeeId || sessionById[session.employeeId]) continue;
    sessionById[session.employeeId] = session;
  }

  return { employeeById, sessionById };
}

export default function createCollusionWorkflows(inngest) {
  const onDetected = inngest.createFunction(
    { id: "collusion-on-detected", retries: 0 },
    { event: "admin/collusion.detected" },
    async ({ event, step }) => {
      const payload = event.data || {};
      const snapshotId = String(payload.snapshotId || "");
      const employeeIds = [...new Set(payload.employeeIds || [])].map(String).filter(Boolean);
      if (!snapshotId || employeeIds.length < 2) {
        return { skipped: true, reason: "snapshotId or employeeIds missing" };
      }

      const snapshot = await step.run("fetch-snapshot", async () => BehavioralGraph.findOne({ snapshotId }).lean());
      if (!snapshot) {
        return { skipped: true, reason: "snapshot missing" };
      }

      const targetGroup = (snapshot.collusionGroups || []).find((group) => group.groupId === payload.groupId)
        || (snapshot.collusionGroups || []).find((group) => JSON.stringify((group.employeeIds || []).slice().sort()) === JSON.stringify(employeeIds.slice().sort()));
      const relevantEdges = (snapshot.edges || []).filter(
        (edge) => employeeIds.includes(edge.employeeA) && employeeIds.includes(edge.employeeB),
      );

      const { employeeById, sessionById } = await step.run("load-employee-context", async () => loadEmployeeContext(employeeIds));
      const latestScores = await step.run("load-latest-scores", async () => {
        const docs = await ITSScore.find({ employeeId: { $in: employeeIds } }).sort({ timestamp: -1, createdAt: -1 }).lean();
        const map = new Map();
        for (const doc of docs) {
          if (!doc?.employeeId || map.has(doc.employeeId)) continue;
          map.set(doc.employeeId, doc);
        }
        return Object.fromEntries(map);
      });

      const employeeNames = employeeIds.map((employeeId) => employeeById?.[employeeId]?.name || employeeId);
      const scoreSummary = employeeIds.map((employeeId) => ({
        employeeId,
        employeeName: employeeById?.[employeeId]?.name || employeeId,
        itsScore: Number(latestScores?.[employeeId]?.itsScoreFinal ?? latestScores?.[employeeId]?.its_score ?? 0),
        sessionId: latestScores?.[employeeId]?.sessionId || sessionById?.[employeeId]?.sessionId || "",
      }));
      const evidenceFields = [...new Set(relevantEdges.flatMap((edge) => edge.evidenceFields || []))];

      const prompt = `You are a cybersecurity analyst. A multi-employee behavioral correlation analysis has flagged a potential coordinated insider threat. The following employees showed correlated suspicious behavior: ${employeeNames.join(", ")}. The dominant pattern detected is ${payload.dominantPattern}. Their individual ITS Scores are ${scoreSummary.map((item) => `${item.employeeName}: ${item.itsScore.toFixed(2)}`).join(", ")}. The group collusion score is ${Number(payload.groupCollusionScore || 0).toFixed(2)}/1.0. The correlated behaviors include: ${evidenceFields.join(", ") || "pattern-level temporal alignment"}. Write a concise 4-sentence incident report for the security manager explaining what the pattern means, why it is suspicious, and what investigation steps should be taken immediately.`;
      const groqNarrative = await step.run("build-groq-narrative", async () => buildNarrative(prompt));

      const config = await step.run("load-manager-email", async () => AIGuardConfig.findOne().lean());
      const managerEmail = config?.managerEmail || process.env.IT_ADMIN_EMAIL || process.env.HR_EMAIL || "";
      const emailResult = await step.run("send-collusion-email", async () =>
        sendCollusionEmail({
          to: managerEmail,
          subject: `?? [Admin View] Coordinated Threat Detected — ${employeeNames.join(" & ")}`,
          html: `
            <h1>Coordinated Threat Detected</h1>
            <p><strong>Employees:</strong> ${employeeNames.join(", ")}</p>
            <p><strong>Individual ITS Scores:</strong> ${scoreSummary.map((item) => `${item.employeeName}: ${item.itsScore.toFixed(3)}`).join(", ")}</p>
            <p><strong>Group Collusion Score:</strong> ${Number(payload.groupCollusionScore || 0).toFixed(3)}</p>
            <p><strong>Dominant Pattern:</strong> ${payload.dominantPattern}</p>
            <p><strong>Evidence Fields:</strong> ${evidenceFields.join(", ") || "pattern-level temporal alignment"}</p>
            <p><strong>Timestamp:</strong> ${payload.timestamp || new Date().toISOString()}</p>
            <p><strong>Session IDs:</strong> ${scoreSummary.map((item) => item.sessionId || "unknown").join(", ")}</p>
            <p><strong>AI Narrative:</strong> ${groqNarrative}</p>
            <p><strong>Dashboard Reference:</strong> Collusion Detection / Snapshot ${snapshotId}</p>
          `,
        }),
      );

      const alert = await step.run("save-collusion-alert", async () =>
        CollusionAlert.create({
          alertId: randomUUID(),
          timestamp: new Date(),
          employeeIds,
          employeeNames,
          groupCollusionScore: Number(payload.groupCollusionScore || 0),
          dominantPattern: payload.dominantPattern || targetGroup?.dominantPattern || "TEMPORAL_ALIGNMENT",
          snapshotId,
          edgeSummary: relevantEdges,
          groqNarrative,
          emailSent: Boolean(emailResult?.ok),
          resolvedByAdmin: false,
          resolvedAt: null,
        }),
      );

      const collusionBoost = Math.min(1, Number(payload.groupCollusionScore || 0) * 0.3);
      for (const item of scoreSummary) {
        const latestScore = latestScores?.[item.employeeId];
        if (!latestScore?._id) continue;
        const boostedScore = Math.min(1, Number(latestScore.itsScoreFinal ?? latestScore.its_score ?? 0) + collusionBoost);
        await step.run(`boost-score-${item.employeeId}`, async () =>
          ITSScore.updateOne(
            { _id: latestScore._id },
            {
              $set: {
                itsScoreFinal: boostedScore,
                collusionBoost,
                breach: boostedScore >= 0.7,
              },
            },
          ),
        );

        if (boostedScore >= 0.7) {
          await step.run(`emit-threat-${item.employeeId}`, async () =>
            inngest.send({
              name: "admin/threat.detected",
              data: {
                employeeId: item.employeeId,
                sessionId: item.sessionId,
                itsScore: boostedScore,
                timestamp: new Date().toISOString(),
                triggeredBy: "collusion-workflow",
                collusionBoost,
                snapshotId,
                dominantPattern: payload.dominantPattern || targetGroup?.dominantPattern || "TEMPORAL_ALIGNMENT",
              },
            }),
          );
        }
      }

      return {
        ok: true,
        alertId: alert.alertId,
        emailSent: Boolean(emailResult?.ok),
      };
    },
  );

  return [onDetected];
}

