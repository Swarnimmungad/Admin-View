import axios from "axios";
import mongoose from "mongoose";
import Groq from "groq-sdk";
import DataSyncService from "../services/DataSync.js";
import guardModeService from "../services/guardModeService.js";

const AGENT_SECRET = process.env.AGENT_SECRET || "adminview-agent-2026";
const AGENT_ACTION_TIMEOUT_MS = Number(process.env.INNGEST_AGENT_TIMEOUT_MS || 3000);
const OFF_HOURS_DEDUPE_MS = 30_000;
const recentOffHoursEvents = new Map();

const dataSyncService = new DataSyncService();

const groqClient = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

async function ensureEmployeeModels() {
  await dataSyncService.setupEmployeeDBConnection();
  return dataSyncService.employeeModels;
}

async function getEmployeeContext(employeeId, sessionId) {
  const models = await ensureEmployeeModels();
  const Employee = models.Employee;
  const Session = models.Session;
  const employee = Employee ? await Employee.findOne({ employeeId }).lean() : null;
  const session = Session
    ? await Session.findOne({ employeeId, ...(sessionId ? { sessionId } : { status: "active" }) })
        .sort({ startTime: -1, createdAt: -1 })
        .lean()
    : null;
  return { employee, session };
}

async function getLatestGeminiLabel(employeeId, sessionId) {
  await dataSyncService.setupEmployeeDBConnection();
  const db = dataSyncService.employeeDB?.db;
  if (!db) return "PENDING";

  const workflowEvent = await db.collection("workflow_events").findOne(
    { employeeId, ...(sessionId ? { sessionId } : {}) },
    {
      sort: { timestamp: -1, createdAt: -1 },
      projection: { detectedWorkflow: 1, frameDescription: 1 },
    },
  );
  if (workflowEvent?.detectedWorkflow) {
    return String(workflowEvent.detectedWorkflow);
  }

  const event = await db.collection("events").findOne(
    { user_id: employeeId, ...(sessionId ? { sessionId } : {}) },
    {
      sort: { ts: -1 },
      projection: { "snapshot.safe_signals.screenIntelligence.category": 1 },
    },
  );

  return String(event?.snapshot?.safe_signals?.screenIntelligence?.category || "PENDING");
}

async function buildGroqSummary(prompt) {
  if (!groqClient) {
    return "AI summary unavailable because the Groq API key is not configured.";
  }

  try {
    const completion = await groqClient.chat.completions.create({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0.2,
      max_tokens: 220,
      messages: [
        {
          role: "system",
          content: "You write concise security alert summaries for managers. Reply with plain text only.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    return String(completion.choices?.[0]?.message?.content || "AI summary unavailable.").trim();
  } catch (error) {
    return `AI summary unavailable: ${error.message}`;
  }
}

async function sendGuardEmail({ to, subject, html }) {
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

  return {
    ok: response.ok,
    status: response.status,
  };
}

async function postAgentShutdown(employeeId, reason) {
  const { session } = await getEmployeeContext(employeeId, null);
  const agentUrl = session?.agentIp
    ? `http://${session.agentIp}:${session.agentPort || 17777}`
    : `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;

  try {
    const response = await axios.post(
      `${agentUrl}/action/shutdown`,
      { employeeId, delay: 30, reason, initiatedBy: "inngest-guard-mode" },
      {
        timeout: AGENT_ACTION_TIMEOUT_MS,
        validateStatus: () => true,
        headers: { "X-Agent-Secret": AGENT_SECRET },
      },
    );
    return response.status >= 200 && response.status < 300;
  } catch {
    return false;
  }
}

function guardConfigHtml(config) {
  return `
    <p><strong>Office hours:</strong> ${config.officeHoursStart} - ${config.officeHoursEnd}</p>
    <p><strong>Work days:</strong> ${(config.officeWorkDays || []).join(", ")}</p>
    <p><strong>Sustained breach threshold:</strong> ${Math.round(Number(config.sustainedBreachDurationMs || 90000) / 1000)} seconds</p>
  `;
}

export function createGuardModeWorkflows(inngest) {
  const onPcTurnedOnOffHours = inngest.createFunction(
    { id: "guard-mode-on-pc-turned-on-off-hours", retries: 0 },
    { event: "admin/employee.session-started" },
    async ({ event, step }) => {
      const payload = event.data || {};
      const employeeId = String(payload.employeeId || "");
      if (!employeeId) return { skipped: true, reason: "employeeId missing" };

      const lastSentAt = recentOffHoursEvents.get(employeeId) || 0;
      if (Date.now() - lastSentAt < OFF_HOURS_DEDUPE_MS) {
        return { skipped: true, reason: "deduplicated" };
      }

      const config = await step.run("load-guard-config", () => guardModeService.getConfig());
      if (!config?.isCurrentlyActive) {
        return { skipped: true, reason: "guard mode inactive" };
      }

      recentOffHoursEvents.set(employeeId, Date.now());

      const { employee } = await step.run("load-employee", () => getEmployeeContext(employeeId, payload.sessionId || ""));
      const employeeName = employee?.name || payload.employeeName || employeeId;
      const geminiLabel = await step.run("fetch-screen-label", () => getLatestGeminiLabel(employeeId, payload.sessionId || ""));
      const prompt = `An employee named ${employeeName} has turned on their PC outside office hours at ${payload.timestamp || new Date().toISOString()}. Their screen content is classified as ${geminiLabel}. Their current ITS Score is ${Number(payload.itsScore || 0).toFixed(2)}. Write a concise 3-sentence alert summary for the manager explaining what is happening and the risk level.`;
      const groqSummary = await step.run("build-groq-summary", () => buildGroqSummary(prompt));
      const emailResult = await step.run("send-email", () =>
        sendGuardEmail({
          to: config.managerEmail,
          subject: `?? [Admin View] Off-Hours PC Activity — ${employeeName}`,
          html: `
            <h1>Off-Hours PC Activity</h1>
            <p><strong>Employee:</strong> ${employeeName} (${employeeId})</p>
            <p><strong>Time:</strong> ${payload.timestamp || new Date().toISOString()}</p>
            <p><strong>ITS Score:</strong> ${Number(payload.itsScore || 0).toFixed(3)}</p>
            <p><strong>Gemini screen classification:</strong> ${geminiLabel}</p>
            <p><strong>Session ID:</strong> ${payload.sessionId || "unknown"}</p>
            <p><strong>AI summary:</strong> ${groqSummary}</p>
          `,
        }),
      );
      await step.run("log-event", () =>
        guardModeService.createEvent({
          employeeId,
          employeeName,
          eventType: "PC_TURNED_ON_OFF_HOURS",
          itsScoreAtEvent: Number(payload.itsScore || 0),
          sessionId: payload.sessionId || "",
          timestamp: payload.timestamp || new Date().toISOString(),
          emailSent: Boolean(emailResult?.ok),
          shutdownTriggered: false,
          geminiScreenLabel: geminiLabel,
          groqSummary,
        }),
      );

      return { ok: true };
    },
  );

  const onSustainedBreach = inngest.createFunction(
    { id: "guard-mode-on-sustained-breach", retries: 0 },
    { event: "admin/guard-mode.sustained-breach" },
    async ({ event, step }) => {
      const payload = event.data || {};
      const employeeId = String(payload.employeeId || "");
      if (!employeeId) return { skipped: true, reason: "employeeId missing" };

      const config = await step.run("load-guard-config", () => guardModeService.getConfig());
      if (!config?.isCurrentlyActive) {
        return { skipped: true, reason: "guard mode inactive" };
      }

      const { employee } = await step.run("load-employee", () => getEmployeeContext(employeeId, payload.sessionId || ""));
      const employeeName = employee?.name || payload.employeeName || employeeId;
      const geminiLabel = await step.run("fetch-screen-label", () => getLatestGeminiLabel(employeeId, payload.sessionId || ""));
      const prompt = `An employee named ${employeeName} has maintained an elevated insider threat score above 0.70 for over ${Math.round(Number(config.sustainedBreachDurationMs || 90000) / 1000)} seconds. Their ITS Score is currently ${Number(payload.itsScore || 0).toFixed(2)}. Their screen is classified as ${geminiLabel}. Write a concise 3-sentence critical alert for the manager.`;
      const groqSummary = await step.run("build-groq-summary", () => buildGroqSummary(prompt));
      const emailResult = await step.run("send-email", () =>
        sendGuardEmail({
          to: config.managerEmail,
          subject: `?? [Admin View] CRITICAL: Sustained Threat Detected — ${employeeName}`,
          html: `
            <h1>Critical Sustained Threat Detected</h1>
            <p><strong>Employee:</strong> ${employeeName} (${employeeId})</p>
            <p><strong>Time:</strong> ${payload.timestamp || new Date().toISOString()}</p>
            <p><strong>ITS Score:</strong> ${Number(payload.itsScore || 0).toFixed(3)}</p>
            <p><strong>Gemini screen classification:</strong> ${geminiLabel}</p>
            <p><strong>Session ID:</strong> ${payload.sessionId || "unknown"}</p>
            <p><strong>AI summary:</strong> ${groqSummary}</p>
          `,
        }),
      );
      const shutdownTriggered = await step.run("shutdown-agent", () =>
        postAgentShutdown(employeeId, "AI Guard Mode sustained breach shutdown"),
      );
      await step.run("log-event", () =>
        guardModeService.createEvent({
          employeeId,
          employeeName,
          eventType: "SUSTAINED_ITS_BREACH",
          itsScoreAtEvent: Number(payload.itsScore || 0),
          sessionId: payload.sessionId || "",
          timestamp: payload.timestamp || new Date().toISOString(),
          emailSent: Boolean(emailResult?.ok),
          shutdownTriggered,
          geminiScreenLabel: geminiLabel,
          groqSummary,
        }),
      );

      return { ok: true, shutdownTriggered };
    },
  );

  const onModeToggled = inngest.createFunction(
    { id: "guard-mode-on-mode-toggled", retries: 0 },
    { event: "admin/guard-mode.toggled" },
    async ({ event, step }) => {
      const payload = event.data || {};
      const config = await step.run("load-guard-config", () => guardModeService.getConfig());
      const emailResult = await step.run("send-email", () =>
        sendGuardEmail({
          to: config.managerEmail,
          subject: `??? [Admin View] AI Guard Mode ${payload.isActive ? "ACTIVATED" : "DEACTIVATED"}`,
          html: `
            <h1>AI Guard Mode ${payload.isActive ? "Activated" : "Deactivated"}</h1>
            <p><strong>Activated by:</strong> ${payload.activatedBy || "system"}</p>
            <p><strong>Timestamp:</strong> ${payload.timestamp || new Date().toISOString()}</p>
            ${guardConfigHtml(config)}
          `,
        }),
      );
      await step.run("log-event", () =>
        guardModeService.createEvent({
          employeeId: "",
          employeeName: "",
          eventType: payload.isActive ? "GUARD_MODE_ACTIVATED" : "GUARD_MODE_DEACTIVATED",
          itsScoreAtEvent: 0,
          sessionId: "",
          timestamp: payload.timestamp || new Date().toISOString(),
          emailSent: Boolean(emailResult?.ok),
          shutdownTriggered: false,
          geminiScreenLabel: "",
          groqSummary: `AI Guard Mode ${payload.isActive ? "activated" : "deactivated"} by ${payload.activatedBy || "system"}.`,
        }),
      );
      return { ok: true };
    },
  );

  return [onPcTurnedOnOffHours, onSustainedBreach, onModeToggled];
}

export default createGuardModeWorkflows;
