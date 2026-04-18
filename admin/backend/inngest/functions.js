import crypto from "crypto";
import axios from "axios";
import mongoose from "mongoose";
import { Inngest } from "inngest";
import AuditService from "../services/AuditService.js";
import createGuardModeWorkflows from "./guardModeWorkflows.js";
import createCollusionWorkflows from "./collusionWorkflows.js";
import createBrowserExfilWorkflows from "./browserExfilWorkflows.js";

const auditService = new AuditService();
const AGENT_SECRET =
  process.env.AGENT_SECRET || "adminview-agent-2026";
const AGENT_ACTION_TIMEOUT_MS = Number(
  process.env.INNGEST_AGENT_TIMEOUT_MS || 500,
);
const EMAIL_TIMEOUT_MS = Number(process.env.INNGEST_EMAIL_TIMEOUT_MS || 500);

const adminEmails = () =>
  [process.env.HR_EMAIL, process.env.IT_ADMIN_EMAIL].filter(Boolean);

async function getAgentUrl(employeeId) {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      return `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;
    }

    const session = await db.collection("sessions").findOne(
      { employeeId, status: "active" },
      {
        sort: { startTime: -1 },
        projection: { agentIp: 1, agentPort: 1 },
      },
    );

    if (session?.agentIp) {
      return `http://${session.agentIp}:${session.agentPort || 17777}`;
    }
  } catch (error) {
    console.error("[Inngest] getAgentUrl failed:", error.message);
  }

  return `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;
}

async function postAgentAction(employeeId, path, payload) {
  const agentUrl = await getAgentUrl(employeeId);
  try {
    const response = await axios.post(`${agentUrl}${path}`, payload, {
      timeout: AGENT_ACTION_TIMEOUT_MS,
      validateStatus: () => true,
      headers: {
        "X-Agent-Secret": AGENT_SECRET,
      },
    });
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      agentUrl,
      body: response.data,
    };
  } catch (error) {
    return {
      ok: false,
      agentUrl,
      error: error.message,
      code: error.code || null,
    };
  }
}

async function sendThreatEmail(eventData) {
  const apiKey = process.env.RESEND_API_KEY;
  const recipients = adminEmails();
  if (!apiKey || recipients.length === 0) {
    return {
      ok: false,
      skipped: true,
      reason: "RESEND_API_KEY or recipient emails missing",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);

  try {
    const { default: AdminUser } = await import("../models/AdminUser.js");
    const db = mongoose.connection.db;
    const [employee, triggeringAdmin, latestThreatSnapshot] = await Promise.all([
      db?.collection("employees")?.findOne(
        { employeeId: eventData.employeeId },
        { projection: { employeeId: 1, name: 1, email: 1, workspaceId: 1 } },
      ) || null,
      eventData.triggeredBy && eventData.triggeredBy !== "system"
        ? AdminUser.findById(eventData.triggeredBy)
            .select("name email")
            .lean()
        : Promise.resolve(null),
      db?.collection("threatanalytics")?.findOne(
        { employeeId: eventData.employeeId },
        { sort: { updatedAt: -1 } },
      ) || null,
    ]);
    const topFeatures = [
      "terminal_open_flag",
      "after_hours_login",
      "clipboard_copy_count",
    ];
    const employeeLabel = employee?.name || eventData.employeeId;
    const initiatedBy =
      triggeringAdmin?.email ||
      triggeringAdmin?.name ||
      eventData.triggeredBy ||
      "system";
    const score = latestThreatSnapshot?.currentITSScore ?? eventData.itsScore;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || "AdminView <onboarding@resend.dev>",
        to: recipients,
        subject: `AdminView Threat Alert - ${employeeLabel}`,
        html: `
          <h1>AdminView Threat Alert</h1>
          <p><strong>Employee:</strong> ${employeeLabel} (${eventData.employeeId})</p>
          <p><strong>Triggered By:</strong> ${initiatedBy}</p>
          <p><strong>ITS Score:</strong> ${score}</p>
          <p><strong>Session ID:</strong> ${eventData.sessionId}</p>
          <p><strong>Top features:</strong> ${topFeatures.join(", ")}</p>
        `,
      }),
      signal: controller.signal,
    });

    const body = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      body,
    };
  } catch (error) {
    return {
      ok: false,
      error: error.name === "AbortError" ? "timeout" : error.message,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildAuditPayload(eventData) {
  const sessionData = {
    employeeId: eventData.employeeId,
    sessionId: eventData.sessionId,
    triggerScore: eventData.itsScore,
    timestamp: eventData.timestamp,
  };
  const sha256Hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(sessionData))
    .digest("hex");

  return {
    employeeId: eventData.employeeId,
    sessionId: eventData.sessionId,
    triggerScore: eventData.itsScore,
    workflowsFired: [
      "lockScreenWorkflow",
      "shutdownPCWorkflow",
      "emailAlertWorkflow",
      "auditLogWorkflow",
    ],
    adminNotified: adminEmails(),
    timestamp: eventData.timestamp,
    sha256Hash,
  };
}

export async function runThreatDetectedWorkflows(eventData) {
  const [lockResult, shutdownResult, emailResult, auditPayload] =
    await Promise.allSettled([
      postAgentAction(eventData.employeeId, "/action/lock", {
        employeeId: eventData.employeeId,
        initiatedBy: "inngest",
      }),
      postAgentAction(eventData.employeeId, "/action/shutdown", {
        employeeId: eventData.employeeId,
        delay: 30,
        initiatedBy: "inngest",
      }),
      sendThreatEmail(eventData),
      (async () => {
        const payload = buildAuditPayload(eventData);
        await auditService.log({
          action: "workflow_threat_detected",
          actorId: "system",
          actorRole: "system",
          resourceType: "session",
          resourceId: eventData.sessionId,
          reason: "admin/threat.detected",
          payload,
        });
        return payload;
      })(),
    ]);

  return {
    lockResult,
    shutdownResult,
    emailResult,
    auditPayload,
  };
}

export const inngest = new Inngest({
  id: process.env.INNGEST_APP_ID || "adminview-admin-backend",
  eventKey: process.env.INNGEST_EVENT_KEY,
});

export const lockScreenWorkflow = inngest.createFunction(
  { id: "lock-screen", retries: 0 },
  { event: "admin/threat.detected" },
  async ({ event, step }) =>
    step.run("lock-screen", async () =>
      postAgentAction(event.data.employeeId, "/action/lock", {
        employeeId: event.data.employeeId,
        initiatedBy: "inngest",
      }),
    ),
);

export const shutdownPCWorkflow = inngest.createFunction(
  { id: "shutdown-pc", retries: 0 },
  { event: "admin/threat.detected" },
  async ({ event, step }) =>
    step.run("shutdown-pc", async () =>
      postAgentAction(event.data.employeeId, "/action/shutdown", {
        employeeId: event.data.employeeId,
        delay: 30,
        initiatedBy: "inngest",
      }),
    ),
);

export const emailAlertWorkflow = inngest.createFunction(
  { id: "email-alert", retries: 0 },
  { event: "admin/threat.detected" },
  async ({ event, step }) =>
    step.run("send-email-alert", async () => sendThreatEmail(event.data)),
);

export const auditLogWorkflow = inngest.createFunction(
  { id: "audit-log", retries: 0 },
  { event: "admin/threat.detected" },
  async ({ event, step }) =>
    step.run("write-audit-log", async () => {
      const payload = buildAuditPayload(event.data);
      await auditService.log({
        action: "workflow_threat_detected",
        actorId: "system",
        actorRole: "system",
        resourceType: "session",
        resourceId: event.data.sessionId,
        reason: "admin/threat.detected",
        payload,
      });
      return payload;
    }),
);

export const allFunctions = [
  lockScreenWorkflow,
  shutdownPCWorkflow,
  emailAlertWorkflow,
  auditLogWorkflow,
  ...createGuardModeWorkflows(inngest),
  ...createCollusionWorkflows(inngest),
  ...createBrowserExfilWorkflows(inngest),
];

export const registerInngestFunctions = async () => ({
  inngest,
  functions: allFunctions,
});

export const functions = allFunctions;
