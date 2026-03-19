import crypto from "crypto";
import AccessRequest from "../models/AccessRequest.js";
import AdminUser from "../models/AdminUser.js";
import DelegatedAccess from "../models/DelegatedAccess.js";
import Workspace from "../models/Workspace.js";
import AuditService from "./AuditService.js";
import { evaluateAccessRequest } from "./AISuperAdminService.js";

const auditService = new AuditService();

function formatAdminName(admin) {
  return admin?.username || admin?.name || admin?.email || "Admin";
}

function getAdminBackendUrl() {
  return (process.env.ADMIN_BACKEND_URL || "http://localhost:5001").replace(/\/+$/, "");
}

async function sendMail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) {
    return { skipped: true };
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

  if (!response.ok) {
    const body = await response.text();
    console.warn("[AccessRequestService] sendMail failed:", body);
    return {
      skipped: true,
      error: body,
      status: response.status,
    };
  }

  return response.json().catch(() => ({}));
}

function normalizeDurationHours(value) {
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours <= 0) {
    return 8;
  }
  return hours;
}

export async function sendApprovalEmail(
  request,
  approver,
  requester,
  workspace,
) {
  const baseUrl = getAdminBackendUrl();
  const approveUrl = `${baseUrl}/api/workspace-access/respond?token=${request.approvalToken}&action=approve`;
  const denyUrl = `${baseUrl}/api/workspace-access/respond?token=${request.approvalToken}&action=deny`;
  const subject = `AdminView: Access request for your workspace - ${workspace.name}`;

  const html = `
    <html>
      <body style="font-family: Arial, sans-serif; line-height: 1.5;">
        <h2>Workspace Access Request</h2>
        <p><strong>Requester:</strong> ${formatAdminName(requester)} (${requester.email})</p>
        <p><strong>Workspace:</strong> ${workspace.name}</p>
        <p><strong>Reason:</strong> ${request.reason}</p>
        <p>
          <a href="${approveUrl}" style="display:inline-block;padding:12px 18px;background:#166534;color:#fff;text-decoration:none;border-radius:6px;margin-right:12px;">APPROVE ACCESS</a>
          <a href="${denyUrl}" style="display:inline-block;padding:12px 18px;background:#991b1b;color:#fff;text-decoration:none;border-radius:6px;">DENY ACCESS</a>
        </p>
        <p>This link expires in 24 hours.</p>
        <p>Access will be granted for 8 hours if approved.</p>
      </body>
    </html>
  `;

  return sendMail({
    to: approver.email,
    subject,
    html,
  });
}

async function sendRequesterNotification({ requester, workspace, approved, expiresAt }) {
  if (!requester?.email) {
    return { skipped: true };
  }

  const subject = approved
    ? `AdminView: Access approved for ${workspace.name}`
    : `AdminView: Access request denied for ${workspace.name}`;
  const html = approved
    ? `<html><body><p>Your access to <strong>${workspace.name}</strong> has been approved.</p><p>It expires at ${expiresAt?.toISOString() || "N/A"}.</p></body></html>`
    : `<html><body><p>Your access request for <strong>${workspace.name}</strong> was denied.</p></body></html>`;

  return sendMail({
    to: requester.email,
    subject,
    html,
  });
}

export async function sendAIEvaluationNotification(requestingAdmin, workspace, request) {
  if (!requestingAdmin?.email) {
    return { skipped: true };
  }

  return sendMail({
    to: requestingAdmin.email,
    subject: "AdminView: Your access request is being evaluated by AI",
    html: `
      <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2>AI Super Admin Review</h2>
          <p>Your request to access workspace <strong>${workspace.name}</strong> has been received.</p>
          <p>The workspace owner is no longer active.</p>
          <p>Our AI Super Admin is reviewing your request and audit history.</p>
          <p>You will receive a decision email within 60 seconds.</p>
          <p><strong>Request reason on file:</strong> ${request.reason}</p>
        </body>
      </html>
    `,
  });
}

export async function sendDecisionEmail(admin, workspace, decisionData) {
  if (!admin?.email) {
    return { skipped: true };
  }

  if (decisionData.decision === "approved") {
    return sendMail({
      to: admin.email,
      subject: `AdminView AI: Access APPROVED - ${workspace.name}`,
      html: `
        <html>
          <body style="font-family: Arial, sans-serif; line-height: 1.5;">
            <h2>Access Approved</h2>
            <p><strong>Workspace:</strong> ${workspace.name}</p>
            <p><strong>Reasoning:</strong> ${decisionData.reasoning}</p>
            <p><strong>Conditions:</strong> ${decisionData.conditions || "None"}</p>
            <p><strong>Expires At:</strong> ${decisionData.expiresAt?.toISOString?.() || "N/A"}</p>
            <p><strong>Confidence:</strong> ${decisionData.confidence}</p>
            <p>This decision was made autonomously by the AdminView AI Super Admin. It has been logged to the immutable audit trail with hash: ${decisionData.sha256Hash}</p>
          </body>
        </html>
      `,
    });
  }

  return sendMail({
    to: admin.email,
    subject: `AdminView AI: Access DENIED - ${workspace.name}`,
    html: `
      <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2>Access Denied</h2>
          <p><strong>Workspace:</strong> ${workspace.name}</p>
          <p><strong>Reasoning:</strong> ${decisionData.reasoning}</p>
          <p><strong>Risk Factors:</strong> ${(decisionData.riskFactors || []).join(", ") || "None recorded"}</p>
          <p><strong>Confidence:</strong> ${decisionData.confidence}</p>
          <p>You may submit a new request with a more detailed reason.</p>
          <p>This decision was made autonomously by the AdminView AI Super Admin. It has been logged to the immutable audit trail with hash: ${decisionData.sha256Hash}</p>
        </body>
      </html>
    `,
  });
}

export async function sendEscalationEmail(activeAdmin, requester, workspace, result, request) {
  if (!activeAdmin?.email) {
    return { skipped: true };
  }

  const baseUrl = getAdminBackendUrl();
  const approveUrl = `${baseUrl}/api/workspace-access/respond?token=${request.approvalToken}&action=approve`;
  const denyUrl = `${baseUrl}/api/workspace-access/respond?token=${request.approvalToken}&action=deny`;

  return sendMail({
    to: activeAdmin.email,
    subject: `AdminView AI: Access request requires human review - ${workspace.name}`,
    html: `
      <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2>Human Review Required</h2>
          <p><strong>Requester:</strong> ${formatAdminName(requester)} (${requester.email})</p>
          <p><strong>Target workspace:</strong> ${workspace.name}</p>
          <p><strong>AI confidence:</strong> ${result.confidence}</p>
          <p><strong>AI reasoning:</strong> ${result.reasoning}</p>
          <p><strong>Escalation reason:</strong> ${result.escalationReason || "Low confidence"}</p>
          <p>
            <a href="${approveUrl}" style="display:inline-block;padding:12px 18px;background:#166534;color:#fff;text-decoration:none;border-radius:6px;margin-right:12px;">APPROVE ACCESS</a>
            <a href="${denyUrl}" style="display:inline-block;padding:12px 18px;background:#991b1b;color:#fff;text-decoration:none;border-radius:6px;">DENY ACCESS</a>
          </p>
          <p>The AI Super Admin was not confident enough to decide autonomously. Your human judgment is required.</p>
        </body>
      </html>
    `,
  });
}

export async function handleAIDecision(request, result, requestingAdmin, workspace) {
  if (result.decision === "approve") {
    const expiresAt = new Date(
      Date.now() + normalizeDurationHours(result.accessDurationHours) * 60 * 60 * 1000,
    );

    await AccessRequest.findByIdAndUpdate(request._id, {
      status: "approved",
      respondedAt: new Date(),
      approverAdminId: null,
    });

    await DelegatedAccess.create({
      adminId: request.requestingAdminId,
      workspaceId: request.targetWorkspaceId,
      grantedBy: null,
      accessRequestId: request._id,
      expiresAt,
      isActive: true,
    });

    await sendDecisionEmail(requestingAdmin, workspace, {
      decision: "approved",
      reasoning: result.reasoning,
      conditions: result.conditions,
      expiresAt,
      confidence: result.confidence,
      sha256Hash: result.sha256Hash,
    });
    return;
  }

  if (result.decision === "deny") {
    await AccessRequest.findByIdAndUpdate(request._id, {
      status: "denied",
      respondedAt: new Date(),
      approverAdminId: null,
    });

    await sendDecisionEmail(requestingAdmin, workspace, {
      decision: "denied",
      reasoning: result.reasoning,
      riskFactors: result.riskFactors,
      confidence: result.confidence,
      sha256Hash: result.sha256Hash,
    });
    return;
  }

  await AccessRequest.findByIdAndUpdate(request._id, {
    status: "pending",
    respondedAt: null,
    approverAdminId: null,
  });

  const activeAdmins = await AdminUser.find({
    status: "active",
    _id: { $ne: request.requestingAdminId },
  })
    .select("username email")
    .limit(3)
    .lean();

  for (const admin of activeAdmins) {
    // best-effort escalation broadcast
    await sendEscalationEmail(admin, requestingAdmin, workspace, result, request);
  }
}

export async function createAccessRequest(requestingAdminId, targetWorkspaceId, reason) {
  const workspace = await Workspace.findById(targetWorkspaceId).lean();
  if (!workspace) {
    throw new Error("Workspace not found");
  }

  const [targetAdmin, requestingAdmin] = await Promise.all([
    AdminUser.findById(workspace.primaryAdminId).lean(),
    AdminUser.findById(requestingAdminId).lean(),
  ]);

  if (!targetAdmin) {
    throw new Error("Workspace owner not found");
  }

  const isInactiveOwner = targetAdmin.status === "inactive";
  let approverAdminId = isInactiveOwner ? null : targetAdmin._id;
  // When owner is inactive -> AI Super Admin handles this (see AISuperAdminService.js)

  let approverAdmin = null;
  if (!isInactiveOwner) {
    approverAdmin = await AdminUser.findById(approverAdminId).lean();
    if (!approverAdmin) {
      throw new Error("Approver not found");
    }
  }

  const approvalToken = crypto.randomBytes(32).toString("hex");
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000);

  const accessRequest = await AccessRequest.create({
    requestingAdminId,
    targetWorkspaceId,
    targetAdminId: targetAdmin._id,
    approverAdminId,
    reason,
    approvalToken,
    expiresAt,
    createdAt,
  });

  if (!isInactiveOwner) {
    await sendApprovalEmail(
      accessRequest.toObject({ getters: false }),
      approverAdmin,
      requestingAdmin,
      workspace,
    );
    return accessRequest;
  }

  await sendAIEvaluationNotification(requestingAdmin, workspace, accessRequest);

  setTimeout(async () => {
    try {
      const result = await evaluateAccessRequest(accessRequest);
      await handleAIDecision(accessRequest, result, requestingAdmin, workspace);
    } catch (error) {
      console.error("AI Super Admin evaluation failed:", error);
    }
  }, 100);

  return {
    ...accessRequest.toObject(),
    aiEvaluationPending: true,
    message:
      "The workspace owner is inactive. Your request is being evaluated by the AI Super Admin.",
  };
}

export async function respondToRequest(token, action) {
  const request = await AccessRequest.findOne({ approvalToken: token }).select(
    "+approvalToken",
  );
  if (!request) {
    throw new Error("Invalid or expired token");
  }

  if (request.status !== "pending") {
    throw new Error("This request has already been responded to");
  }

  const now = new Date();
  if (request.expiresAt < now) {
    request.status = "expired";
    await request.save();
    throw new Error("This approval link has expired");
  }

  const [workspace, requester, approver] = await Promise.all([
    Workspace.findById(request.targetWorkspaceId).lean(),
    AdminUser.findById(request.requestingAdminId).lean(),
    AdminUser.findById(request.approverAdminId).lean(),
  ]);

  if (!workspace || !requester) {
    throw new Error("Request dependencies could not be loaded");
  }

  if (action === "approve") {
    request.status = "approved";
    request.respondedAt = now;
    await request.save();

    const delegatedAccess = await DelegatedAccess.create({
      adminId: request.requestingAdminId,
      workspaceId: request.targetWorkspaceId,
      grantedBy: request.approverAdminId,
      accessRequestId: request._id,
      expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
      isActive: true,
    });

    await auditService.log({
      type: "workspace_access_granted",
      action: "workspace_access_granted",
      actorId: request.requestingAdminId.toString(),
      actorRole: "admin",
      resourceType: "workspace",
      resourceId: request.targetWorkspaceId.toString(),
      reason: request.reason,
      payload: {
        requestingAdminId: request.requestingAdminId.toString(),
        targetWorkspaceId: request.targetWorkspaceId.toString(),
        approvedBy: request.approverAdminId?.toString() || null,
        expiresAt: delegatedAccess.expiresAt,
        workspaceId: request.targetWorkspaceId.toString(),
      },
    });

    await sendRequesterNotification({
      requester,
      workspace,
      approved: true,
      expiresAt: delegatedAccess.expiresAt,
    });

    return {
      action,
      workspaceName: workspace.name,
      requestingAdminName: formatAdminName(requester),
      expiresAt: delegatedAccess.expiresAt,
    };
  }

  if (action === "deny") {
    request.status = "denied";
    request.respondedAt = now;
    await request.save();

    await auditService.log({
      type: "workspace_access_denied",
      action: "workspace_access_denied",
      actorId: request.requestingAdminId.toString(),
      actorRole: "admin",
      resourceType: "workspace",
      resourceId: request.targetWorkspaceId.toString(),
      reason: request.reason,
      payload: {
        requestingAdminId: request.requestingAdminId.toString(),
        targetWorkspaceId: request.targetWorkspaceId.toString(),
        approvedBy: request.approverAdminId?.toString() || null,
        workspaceId: request.targetWorkspaceId.toString(),
      },
    });

    await sendRequesterNotification({
      requester,
      workspace,
      approved: false,
    });

    return {
      action,
      workspaceName: workspace.name,
      requestingAdminName: formatAdminName(requester),
      expiresAt: null,
    };
  }

  throw new Error("Invalid action");
}

export async function revokeExpiredAccess() {
  const now = new Date();
  const expiredAccess = await DelegatedAccess.find({
    isActive: true,
    revokedAt: null,
    expiresAt: { $lt: now },
  });

  for (const access of expiredAccess) {
    access.isActive = false;
    access.revokedAt = now;
    await access.save();

    await auditService.log({
      type: "workspace_access_expired",
      action: "workspace_access_expired",
      actorId: access.adminId.toString(),
      actorRole: "admin",
      resourceType: "workspace",
      resourceId: access.workspaceId.toString(),
      payload: {
        workspaceId: access.workspaceId.toString(),
        grantedBy: access.grantedBy?.toString?.() || null,
        expiresAt: access.expiresAt,
      },
    });
  }
}

export async function getTokenForTest(requestId) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Not available in production");
  }

  const request = await AccessRequest.findById(requestId).select("+approvalToken");
  if (!request) {
    throw new Error("Request not found");
  }

  return request.approvalToken;
}

export const AccessRequestService = {
  createAccessRequest,
  sendApprovalEmail,
  sendAIEvaluationNotification,
  sendDecisionEmail,
  sendEscalationEmail,
  handleAIDecision,
  respondToRequest,
  revokeExpiredAccess,
  getTokenForTest,
};

export default AccessRequestService;
