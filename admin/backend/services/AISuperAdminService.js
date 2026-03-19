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

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const dataSyncService = new DataSyncService();
const auditService = new AuditService();
const CONFIDENCE_THRESHOLD = 0.7;

async function waitForEmployeeModel() {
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
      accountAge: requestingAdmin?.createdAt
        ? `${Math.floor((Date.now() - new Date(requestingAdmin.createdAt).getTime()) / (1000 * 60 * 60 * 24))} days`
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
  return `You are the AI Super Admin for AdminView, an insider threat detection platform.

Your role is to evaluate workspace access requests when the original workspace
owner has left the company. You must decide whether to APPROVE, DENY, or ESCALATE
this request based on security principles and the evidence provided.

You must respond with ONLY a valid JSON object. No preamble, no explanation outside
the JSON, no markdown code fences. Just the raw JSON object.

═══════════════════════════════════════
ACCESS REQUEST DETAILS
═══════════════════════════════════════
Request ID:      ${context.request.id}
Reason given:    "${context.request.reason}"
Requested at:    ${context.request.createdAt}
Expires at:      ${context.request.expiresAt}

═══════════════════════════════════════
REQUESTING ADMIN PROFILE
═══════════════════════════════════════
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

═══════════════════════════════════════
TARGET WORKSPACE SITUATION
═══════════════════════════════════════
Workspace name:        ${context.targetWorkspace.name}
Description:           ${context.targetWorkspace.description}
Employee count:        ${context.targetWorkspace.employeeCount}
Original owner:        ${context.targetWorkspace.originalOwner} (${context.targetWorkspace.ownerLeftStatus})
Active threats (7d):   ${context.workspaceSituation.activeThreatsLast7Days}
Highest threat score:  ${context.workspaceSituation.highestThreatScore}

═══════════════════════════════════════
DECISION RULES YOU MUST FOLLOW
═══════════════════════════════════════
ALWAYS DENY if:
- The requesting admin was ever flagged as an insider threat (threatEventCount > 0)
- The requesting admin has 2 or more previously denied access requests
- The stated reason is fewer than 20 words or is vague (e.g. "need access", "urgent")
- The requesting admin already has delegated access to 3 or more other workspaces

APPROVE only if:
- The reason clearly explains a specific operational need
- The requesting admin has a clean security history
- The workspace has active unresolved threats that genuinely require attention
- confidence >= 0.70

ESCALATE if:
- You are uncertain about any factor
- confidence < 0.70
- The situation does not clearly fit APPROVE or DENY
- The workspace has no active threats but the reason claims urgency

Your confidence score must reflect genuine uncertainty — do not inflate it.
A confidence of 0.70 means you are reasonably sure. 0.95 means near-certain.

═══════════════════════════════════════
REQUIRED JSON RESPONSE FORMAT
═══════════════════════════════════════
{
  "decision": "approve" | "deny" | "escalate",
  "confidence": <float between 0.0 and 1.0>,
  "reasoning": "<2-4 sentences explaining the decision in plain English>",
  "riskFactors": ["<factor 1>", "<factor 2>"],
  "mitigatingFactors": ["<factor 1>", "<factor 2>"],
  "accessDurationHours": <8 | 4 | 0>,
  "conditions": "<any conditions on the access, or null>",
  "escalationReason": "<only present if decision is escalate, else null>"
}

accessDurationHours: 8 for approve, 4 for borderline approve, 0 for deny/escalate.
`;
}

export async function evaluateAccessRequest(accessRequest) {
  const context = await buildDecisionContext(accessRequest);

  let aiResponse = null;
  let lastError = null;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const completion = await groq.chat.completions.create({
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

  const reasonWordCount = String(context.request.reason || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const vagueReason = /^(need access|urgent|please approve|help|access)$/i.test(
    String(context.request.reason || "").trim(),
  );
  const noThreatUrgencyMismatch =
    context.workspaceSituation.activeThreatsLast7Days === 0 &&
    /urgent|immediate|high-risk|threat/i.test(String(context.request.reason || ""));

  if (
    context.requesterHistory.wasEverFlaggedAsThreat ||
    context.requesterHistory.deniedRequests >= 2 ||
    reasonWordCount < 20 ||
    vagueReason ||
    context.requesterHistory.currentDelegations >= 3
  ) {
    aiResponse.decision = "deny";
    aiResponse.confidence = Math.max(Number(aiResponse.confidence || 0), 0.9);
    aiResponse.accessDurationHours = 0;
    aiResponse.conditions = null;
    aiResponse.escalationReason = null;
    aiResponse.reasoning =
      aiResponse.reasoning ||
      "The request violated one or more mandatory denial rules in the access policy.";
    aiResponse.riskFactors = Array.from(
      new Set([
        ...(Array.isArray(aiResponse.riskFactors) ? aiResponse.riskFactors : []),
        ...(reasonWordCount < 20 || vagueReason ? ["Insufficient request detail"] : []),
        ...(context.requesterHistory.deniedRequests >= 2 ? ["Repeated denied requests"] : []),
        ...(context.requesterHistory.currentDelegations >= 3
          ? ["Too many active delegations"]
          : []),
        ...(context.requesterHistory.wasEverFlaggedAsThreat
          ? ["Requester flagged in prior threat history"]
          : []),
      ]),
    );
  } else if (noThreatUrgencyMismatch) {
    aiResponse.decision = "escalate";
    aiResponse.accessDurationHours = 0;
    aiResponse.conditions = null;
    aiResponse.escalationReason =
      "Reason claims urgent threat activity, but the workspace has no active threat records in the last 7 days.";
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
      targetAdminId: accessRequest.targetAdminId.toString(),
      sha256Hash,
      evaluatedBy: "ai-super-admin",
      model: "llama-3.3-70b-versatile",
    },
  });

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
    evaluatedBy: "ai-super-admin",
    model: "llama-3.3-70b-versatile",
  };
}

export default {
  buildDecisionContext,
  buildPrompt,
  evaluateAccessRequest,
};
