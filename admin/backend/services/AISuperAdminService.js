import crypto from "crypto";
import dotenv from "dotenv";
import Groq from "groq-sdk";
import AuditLog from "../models/AuditLog.js";
import AdminUser from "../models/AdminUser.js";
import Workspace from "../models/Workspace.js";
import DelegatedAccess from "../models/DelegatedAccess.js";
import AccessRequest from "../models/AccessRequest.js";
import DataSyncService from "./DataSync.js";
import AuditService from "./AuditService.js";

dotenv.config();

let groq = null;
let dataSyncService = null;
const auditService = new AuditService();
const CONFIDENCE_THRESHOLD = 0.6;

function getGroqClient() {
  if (groq) return groq;
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY is missing");
  }
  groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groq;
}

async function waitForEmployeeModel() {
  if (!dataSyncService) {
    dataSyncService = new DataSyncService();
  }
  while (!dataSyncService.employeeModels.Employee) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return dataSyncService.employeeModels.Employee;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseAccountAgeDays(context) {
  const createdAt = context?.requestingAdmin?.createdAt;
  if (!createdAt) return 0;
  const createdTime = new Date(createdAt).getTime();
  if (!Number.isFinite(createdTime) || Number.isNaN(createdTime)) return 0;
  return Math.floor((Date.now() - createdTime) / 86400000);
}

function calculateWordCount(reason) {
  return String(reason || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function isGenericReason(reason) {
  const normalized = String(reason || "").trim().toLowerCase();
  if (!normalized) return true;
  const genericPhrases = [
    "need access",
    "urgent",
    "check something",
    "review workspace",
  ];
  return genericPhrases.some((phrase) => normalized === phrase || normalized.includes(phrase));
}

export async function buildDecisionContext(accessRequest) {
  const requesterId = accessRequest.requestingAdminId?.toString();
  const workspaceId = accessRequest.targetWorkspaceId?.toString();
  const Employee = await waitForEmployeeModel();

  const [
    requestingAdmin,
    targetWorkspace,
    inactiveAdmin,
    requesterAuditHistory,
    requesterThreatEvents,
    workspaceActiveThreats,
    workspaceEmployeeCount,
    previousRequests,
    existingDelegations,
  ] = await Promise.all([
    AdminUser.findById(accessRequest.requestingAdminId)
      .select("username email status createdAt workspaceId")
      .lean(),
    Workspace.findById(accessRequest.targetWorkspaceId)
      .select("name description primaryAdminId createdAt isActive")
      .lean(),
    AdminUser.findById(accessRequest.targetAdminId)
      .select("username email status createdAt")
      .lean(),
    AuditLog.find({
      actorId: requesterId,
      at: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
    })
      .sort({ at: -1 })
      .limit(20)
      .select("type payload.triggerScore at payload.employeeId")
      .lean(),
    AuditLog.find({
      type: { $in: ["threat_detected", "workflow_threat_detected"] },
      $or: [
        { actorId: requesterId },
        { "payload.requestingAdminId": requesterId },
        { "payload.employeeId": requesterId },
      ],
    })
      .limit(5)
      .select("type payload.triggerScore at")
      .lean(),
    AuditLog.find({
      type: { $in: ["threat_detected", "workflow_threat_detected"] },
      $or: [
        { "payload.workspaceId": workspaceId },
        { "payload.targetWorkspaceId": workspaceId },
      ],
      at: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    })
      .sort({ at: -1 })
      .limit(10)
      .select("type payload.triggerScore payload.employeeId at")
      .lean(),
    Employee.countDocuments({ workspaceId: accessRequest.targetWorkspaceId }),
    AccessRequest.find({
      requestingAdminId: accessRequest.requestingAdminId,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("status targetWorkspaceId reason createdAt respondedAt")
      .lean(),
    DelegatedAccess.find({
      adminId: accessRequest.requestingAdminId,
      isActive: true,
      revokedAt: null,
    })
      .select("workspaceId expiresAt createdAt")
      .lean(),
  ]);

  return {
    request: {
      id: accessRequest._id.toString(),
      reason: accessRequest.reason,
      createdAt: toIso(accessRequest.createdAt),
      expiresAt: toIso(accessRequest.expiresAt),
    },
    requestingAdmin: {
      name: requestingAdmin?.username || requestingAdmin?.email || "Unknown Admin",
      email: requestingAdmin?.email || "",
      status: requestingAdmin?.status || "unknown",
      createdAt: toIso(requestingAdmin?.createdAt),
      accountAge: requestingAdmin?.createdAt
        ? `${Math.floor((Date.now() - new Date(requestingAdmin.createdAt).getTime()) / 86400000)} days`
        : "unknown",
    },
    targetWorkspace: {
      name: targetWorkspace?.name || "Unknown Workspace",
      description: targetWorkspace?.description || "",
      employeeCount: workspaceEmployeeCount,
      isActive: Boolean(targetWorkspace?.isActive),
      originalOwner: inactiveAdmin?.username || inactiveAdmin?.email || "Unknown Owner",
      ownerLeftStatus: inactiveAdmin?.status || "unknown",
    },
    requesterHistory: {
      recentAuditActions: requesterAuditHistory.length,
      wasEverFlaggedAsThreat: requesterThreatEvents.length > 0,
      threatEventCount: requesterThreatEvents.length,
      previousAccessRequests: previousRequests.map((request) => ({
        status: request.status,
        reason: String(request.reason || "").slice(0, 100),
        createdAt: toIso(request.createdAt),
      })),
      currentDelegations: existingDelegations.length,
      deniedRequests: previousRequests.filter((request) => request.status === "denied").length,
    },
    workspaceSituation: {
      activeThreatsLast7Days: workspaceActiveThreats.length,
      highestThreatScore:
        workspaceActiveThreats.length > 0
          ? Math.max(
              ...workspaceActiveThreats.map((entry) => Number(entry?.payload?.triggerScore || 0)),
            )
          : 0,
      recentThreatEmployees: [
        ...new Set(
          workspaceActiveThreats
            .map((entry) => entry?.payload?.employeeId)
            .filter(Boolean)
            .map(String),
        ),
      ],
    },
  };
}

export function buildPrompt(context) {
  return `You are the AI Super Admin for AdminView, an insider threat detection platform. Your job is to make confident, autonomous access decisions.

You are NOT a gatekeeper - you are a trusted security agent with full context. When the evidence supports a decision, make it.
Escalation is reserved for cases where the data is genuinely contradictory or incomplete, not for borderline-reasonable requests.

A clean admin with a specific reason and no red flags should be APPROVED. Do not escalate because the workspace has no active threats - preventive security work is legitimate and common.

You must respond with ONLY a valid JSON object. No preamble, no explanation outside the JSON, no markdown code fences. Just the raw JSON object.

ACCESS REQUEST DETAILS
Request ID:      ${context.request.id}
Reason given:    "${context.request.reason}"
Requested at:    ${context.request.createdAt}
Expires at:      ${context.request.expiresAt}

REQUESTING ADMIN PROFILE
Name:            ${context.requestingAdmin.name}
Email:           ${context.requestingAdmin.email}
Account status:  ${context.requestingAdmin.status}
Account age:     ${context.requestingAdmin.accountAge}
Was ever flagged as insider threat: ${context.requesterHistory.wasEverFlaggedAsThreat}
Threat events on record:           ${context.requesterHistory.threatEventCount}
Recent audit actions (30 days):    ${context.requesterHistory.recentAuditActions}
Previous access requests denied:   ${context.requesterHistory.deniedRequests}
Currently has delegated access to: ${context.requesterHistory.currentDelegations} other workspace(s)
Previous requests: ${JSON.stringify(context.requesterHistory.previousAccessRequests, null, 2)}

TARGET WORKSPACE SITUATION
Workspace name:        ${context.targetWorkspace.name}
Description:           ${context.targetWorkspace.description}
Employee count:        ${context.targetWorkspace.employeeCount}
Original owner:        ${context.targetWorkspace.originalOwner} (${context.targetWorkspace.ownerLeftStatus})
Active threats (7d):   ${context.workspaceSituation.activeThreatsLast7Days}
Highest threat score:  ${context.workspaceSituation.highestThreatScore}

DECISION RULES YOU MUST FOLLOW

ALWAYS DENY - no exceptions, no override:
  - The requesting admin was ever flagged as an insider threat
    (threatEventCount > 0). Security history is non-negotiable.
  - The requesting admin has 3 or more previously denied requests.
    Repeat denials indicate a pattern of misuse.
  - The stated reason is fewer than 15 words OR contains only
    generic phrases like "need access", "urgent", "check something",
    "review workspace" with no specific operational context.
  - The requesting admin already has active delegated access to
    4 or more other workspaces simultaneously.

APPROVE with high confidence (0.80-1.00) when ALL of these are true:
  - Admin has a clean security history (threatEventCount = 0)
  - Admin account is older than 7 days (not a brand new account)
  - Reason is specific - names a concrete task, employee, incident,
    or operational need (not just "there are threats")
  - Admin has fewer than 2 previously denied requests
  - Admin currently has delegated access to 2 or fewer other workspaces

APPROVE with moderate confidence (0.70-0.79) when:
  - All APPROVE conditions above are met BUT
  - The workspace has no active threats and the reason references
    threat activity - this is still valid for preventive security work
  - OR the admin account is newer (3-7 days old) but otherwise clean

ESCALATE only when genuinely uncertain:
  - The requesting admin has 1 previously denied request AND the
    current reason is not substantially different from before
  - The reason contains internal contradictions that cannot be
    resolved from the available data
  - The admin's account was created less than 3 days ago
  - confidence genuinely cannot reach 0.70 after full analysis

IMPORTANT REASONING GUIDANCE:
  - "No active threats" does NOT automatically mean the request is
    suspicious. Security teams often need access for:
      * Routine compliance audits
      * Preventive monitoring
      * Onboarding reviews
      * Incident preparation
      * Coverage during a colleague's absence
    All of these are legitimate even with no active threats.
  - Weigh the REASON quality more than the threat count.
    A specific, detailed reason from a clean admin should approve.
  - A confidence of 0.85 should almost always be APPROVE, not ESCALATE.
    Only escalate if you genuinely cannot reach a clear decision.
  - Your job is to DECIDE, not to defer. Escalation is a last resort,
    not a safety net for borderline cases.

CONFIDENCE CALIBRATION:
  Clean admin + specific reason + no red flags = 0.85-0.95 -> APPROVE
  Clean admin + vague-but-not-empty reason = 0.70-0.80 -> APPROVE
  Mixed signals (one red flag, otherwise clean) = 0.60-0.69 -> ESCALATE
  Multiple red flags = 0.30-0.59 -> DENY with confidence
  Hard deny rule triggered = 1.00 -> DENY immediately

REQUIRED JSON RESPONSE FORMAT
{
  "decision": "approve" | "deny" | "escalate",
  "confidence": <float between 0.0 and 1.0>,
  "reasoning": "<2-4 sentences explaining the decision in plain English>",
  "riskFactors": ["<factor 1>", "<factor 2>"],
  "mitigatingFactors": ["<factor 1>", "<factor 2>"],
  "accessDurationHours": <8 | 4 | 0>,
  "conditions": "<any conditions on the access, or null>",
  "escalationReason": "<only present if decision is escalate, else null>"
}`;
}

export async function buildHardDecision(
  decision,
  confidence,
  reasoning,
  riskFactors,
  accessRequest,
  context,
  durationHours = 0,
  options = {},
) {
  const payload = {
    requestId: accessRequest._id.toString(),
    decision,
    confidence,
    reasoning,
    riskFactors,
    mitigatingFactors: [],
    accessDurationHours: durationHours,
    conditions: null,
    escalationReason: null,
    context,
    timestamp: new Date().toISOString(),
    decidedBy: "pre-flight-rules",
  };

  const sha256Hash = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");

  if (options.persistAudit !== false) {
    await auditService.log({
      type: "ai_super_admin_decision",
      action: "ai_super_admin_decision",
      actorId: "ai-super-admin",
      actorRole: "ai-agent",
      resourceType: "workspace_access_request",
      resourceId: accessRequest._id.toString(),
      reason: reasoning,
      payload: {
        ...payload,
        requestingAdminId: accessRequest.requestingAdminId.toString(),
        targetWorkspaceId: accessRequest.targetWorkspaceId.toString(),
        targetAdminId: accessRequest.targetAdminId?.toString?.() || null,
        sha256Hash,
        evaluatedBy: "ai-super-admin-preflight",
        model: "deterministic-rules",
      },
    });
  }

  return {
    decision,
    confidence,
    reasoning,
    riskFactors,
    mitigatingFactors: [],
    accessDurationHours: durationHours,
    conditions: null,
    escalationReason: null,
    sha256Hash,
    decidedBy: "pre-flight-rules",
    evaluatedBy: "ai-super-admin-preflight",
    model: "deterministic-rules",
  };
}

export async function evaluateAccessRequest(accessRequest, options = {}) {
  const context = options.contextOverride || (await buildDecisionContext(accessRequest));
  const wordCount = calculateWordCount(accessRequest.reason);
  const accountAgeDays = parseAccountAgeDays(context);

  if (context.requesterHistory.wasEverFlaggedAsThreat) {
    return buildHardDecision(
      "deny",
      1.0,
      "Request denied: this admin has a recorded insider threat event. Access cannot be granted.",
      ["Admin has insider threat history"],
      accessRequest,
      context,
      0,
      options,
    );
  }

  if (wordCount < 15) {
    return buildHardDecision(
      "deny",
      1.0,
      `Request denied: reason contains only ${wordCount} words. Minimum 15 words required with specific operational context.`,
      ["Insufficient reason - fewer than 15 words"],
      accessRequest,
      context,
      0,
      options,
    );
  }

  if (context.requesterHistory.deniedRequests >= 3) {
    return buildHardDecision(
      "deny",
      0.95,
      "Request denied: this admin has 3 or more previously denied access requests indicating a pattern of misuse.",
      ["Repeated denied requests (3 or more)"],
      accessRequest,
      context,
      0,
      options,
    );
  }

  if (context.requesterHistory.currentDelegations >= 4) {
    return buildHardDecision(
      "deny",
      0.9,
      "Request denied: this admin already has delegated access to 4 or more workspaces simultaneously.",
      ["Excessive concurrent workspace access"],
      accessRequest,
      context,
      0,
      options,
    );
  }

  const isCleanAdmin =
    !context.requesterHistory.wasEverFlaggedAsThreat &&
    context.requesterHistory.deniedRequests === 0 &&
    context.requesterHistory.currentDelegations <= 1;
  const isStrongReason = wordCount >= 25 && String(accessRequest.reason || "").length >= 120;
  const isEstablishedAccount = accountAgeDays >= 14;

  if (isCleanAdmin && isStrongReason && isEstablishedAccount) {
    return buildHardDecision(
      "approve",
      0.92,
      "Request approved: established admin with clean security history and a detailed, specific operational reason.",
      [],
      accessRequest,
      context,
      8,
      options,
    );
  }

  let aiResponse = null;
  let lastError = null;
  const groqClient = options.groqClient || getGroqClient();

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const completion = await groqClient.chat.completions.create({
        model: "llama-3.3-70b-versatile",
        max_tokens: 800,
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content:
              "You are a security AI agent. You must respond with only valid JSON. No other text.",
          },
          {
            role: "user",
            content: buildPrompt(context),
          },
        ],
      });

      const raw = completion.choices[0]?.message?.content?.trim() || "";
      const cleaned = raw
        .replace(/^```json?\n?/i, "")
        .replace(/\n?```$/i, "")
        .trim();
      aiResponse = JSON.parse(cleaned);
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }

  if (!aiResponse) {
    aiResponse = {
      decision: "escalate",
      confidence: 0,
      reasoning:
        "AI evaluation service unavailable after 3 attempts. Manual review required.",
      riskFactors: ["AI service unavailable"],
      mitigatingFactors: [],
      accessDurationHours: 0,
      conditions: null,
      escalationReason: `Groq API error: ${lastError?.message || "unknown"}`,
    };
  }

  const originalDecision = aiResponse.decision;
  const numericConfidence = Number(aiResponse.confidence || 0);
  if (numericConfidence < CONFIDENCE_THRESHOLD && aiResponse.decision !== "escalate") {
    aiResponse.decision = "escalate";
    aiResponse.escalationReason = `Confidence ${numericConfidence} below threshold ${CONFIDENCE_THRESHOLD}. Original decision was: ${originalDecision}`;
    aiResponse.accessDurationHours = 0;
  }

  const decisionPayload = {
    requestId: accessRequest._id.toString(),
    decision: aiResponse.decision,
    confidence: Number(aiResponse.confidence || 0),
    reasoning: aiResponse.reasoning || "",
    riskFactors: Array.isArray(aiResponse.riskFactors) ? aiResponse.riskFactors : [],
    mitigatingFactors: Array.isArray(aiResponse.mitigatingFactors)
      ? aiResponse.mitigatingFactors
      : [],
    accessDurationHours: Number(aiResponse.accessDurationHours || 0),
    conditions: aiResponse.conditions ?? null,
    escalationReason: aiResponse.escalationReason ?? null,
    context,
    timestamp: new Date().toISOString(),
  };

  const sha256Hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(decisionPayload))
    .digest("hex");

  if (options.persistAudit !== false) {
    await auditService.log({
      type: "ai_super_admin_decision",
      action: "ai_super_admin_decision",
      actorId: "ai-super-admin",
      actorRole: "ai-agent",
      resourceType: "workspace_access_request",
      resourceId: accessRequest._id.toString(),
      reason: aiResponse.reasoning || "",
      payload: {
        ...decisionPayload,
        requestingAdminId: accessRequest.requestingAdminId.toString(),
        targetWorkspaceId: accessRequest.targetWorkspaceId.toString(),
        targetAdminId: accessRequest.targetAdminId?.toString?.() || null,
        sha256Hash,
        evaluatedBy: "ai-super-admin",
        model: "llama-3.3-70b-versatile",
      },
    });
  }

  return {
    decision: aiResponse.decision,
    confidence: Number(aiResponse.confidence || 0),
    reasoning: aiResponse.reasoning || "",
    riskFactors: Array.isArray(aiResponse.riskFactors) ? aiResponse.riskFactors : [],
    mitigatingFactors: Array.isArray(aiResponse.mitigatingFactors)
      ? aiResponse.mitigatingFactors
      : [],
    accessDurationHours: Number(aiResponse.accessDurationHours || 0),
    conditions: aiResponse.conditions ?? null,
    escalationReason: aiResponse.escalationReason ?? null,
    sha256Hash,
    decidedBy: "groq",
    evaluatedBy: "ai-super-admin",
    model: "llama-3.3-70b-versatile",
  };
}

export default {
  buildDecisionContext,
  buildPrompt,
  buildHardDecision,
  evaluateAccessRequest,
};
