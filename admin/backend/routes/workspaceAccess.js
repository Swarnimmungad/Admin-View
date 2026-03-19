import express from "express";
import mongoose from "mongoose";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import AccessRequest from "../models/AccessRequest.js";
import DelegatedAccess from "../models/DelegatedAccess.js";
import AdminUser from "../models/AdminUser.js";
import Workspace from "../models/Workspace.js";
import AuditLog from "../models/AuditLog.js";
import AuditService from "../services/AuditService.js";
import AccessRequestService from "../services/AccessRequestService.js";

const router = express.Router();
const auditService = new AuditService();

router.post("/api/workspace-access/request", adminAuthMiddleware, async (req, res) => {
  try {
    const { targetWorkspaceId, reason } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(targetWorkspaceId)) {
      return res.status(400).json({
        success: false,
        error: "targetWorkspaceId must be a valid ObjectId",
      });
    }
    if (typeof reason !== "string" || reason.trim().length < 10 || reason.trim().length > 500) {
      return res.status(400).json({
        success: false,
        error: "reason must be between 10 and 500 characters",
      });
    }

    const request = await AccessRequestService.createAccessRequest(
      req.admin._id,
      targetWorkspaceId,
      reason.trim(),
    );

    return res.status(201).json({
      success: true,
      message:
        request.message ||
        "Access request sent. The workspace owner has been notified.",
      requestId: request._id,
      aiEvaluationPending: Boolean(request.aiEvaluationPending),
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

router.get(
  "/api/workspace-access/ai-decisions",
  adminAuthMiddleware,
  workspaceScope,
  async (req, res) => {
    try {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const workspaceIds = (req.allowedWorkspaceIds || []).map(String);
      const logs = await AuditLog.find({
        type: "ai_super_admin_decision",
        $or: [
          { "payload.requestingAdminId": req.admin._id.toString() },
          { "payload.targetWorkspaceId": { $in: workspaceIds } },
        ],
      })
        .sort({ at: -1 })
        .limit(limit)
        .lean();

      const adminIds = [...new Set(logs.map((log) => log.payload?.requestingAdminId).filter(Boolean))];
      const targetWorkspaceIds = [
        ...new Set(logs.map((log) => log.payload?.targetWorkspaceId).filter(Boolean)),
      ];
      const [admins, workspaces] = await Promise.all([
        AdminUser.find({ _id: { $in: adminIds } }).select("username email").lean(),
        Workspace.find({ _id: { $in: targetWorkspaceIds } }).select("name").lean(),
      ]);
      const adminMap = new Map(admins.map((admin) => [String(admin._id), admin]));
      const workspaceMap = new Map(workspaces.map((workspace) => [String(workspace._id), workspace]));

      return res.json({
        success: true,
        decisions: logs.map((log) => ({
          id: log._id,
          requestId: log.payload?.requestId || log.resourceId,
          decision: log.payload?.decision || null,
          confidence: log.payload?.confidence ?? null,
          reasoning: log.payload?.reasoning || "",
          riskFactors: log.payload?.riskFactors || [],
          mitigatingFactors: log.payload?.mitigatingFactors || [],
          requestingAdminId: adminMap.get(String(log.payload?.requestingAdminId || "")) || null,
          targetWorkspaceId: workspaceMap.get(String(log.payload?.targetWorkspaceId || "")) || null,
          sha256Hash: log.payload?.sha256Hash || log.hash,
          timestamp: log.at,
        })),
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  },
);

router.get(
  "/api/workspace-access/ai-decisions/:requestId",
  adminAuthMiddleware,
  workspaceScope,
  async (req, res) => {
    try {
      const workspaceIds = (req.allowedWorkspaceIds || []).map(String);
      const record = await AuditLog.findOne({
        type: "ai_super_admin_decision",
        "payload.requestId": req.params.requestId,
        $or: [
          { "payload.requestingAdminId": req.admin._id.toString() },
          { "payload.targetWorkspaceId": { $in: workspaceIds } },
        ],
      }).lean();

      if (!record) {
        return res.status(404).json({
          success: false,
          error: "AI decision not found",
        });
      }

      const [requestingAdmin, targetWorkspace] = await Promise.all([
        AdminUser.findById(record.payload?.requestingAdminId)
          .select("username email status")
          .lean(),
        Workspace.findById(record.payload?.targetWorkspaceId)
          .select("name description")
          .lean(),
      ]);

      return res.json({
        success: true,
        decision: {
          id: record._id,
          requestId: record.payload?.requestId || record.resourceId,
          decision: record.payload?.decision || null,
          confidence: record.payload?.confidence ?? null,
          reasoning: record.payload?.reasoning || "",
          riskFactors: record.payload?.riskFactors || [],
          mitigatingFactors: record.payload?.mitigatingFactors || [],
          accessDurationHours: record.payload?.accessDurationHours ?? 0,
          conditions: record.payload?.conditions ?? null,
          escalationReason: record.payload?.escalationReason ?? null,
          requestingAdmin,
          targetWorkspace,
          fullContext: record.payload?.context || null,
          sha256Hash: record.payload?.sha256Hash || record.hash,
          timestamp: record.at,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  },
);

router.get("/api/workspace-access/respond", async (req, res) => {
  const { token, action } = req.query;
  try {
    const result = await AccessRequestService.respondToRequest(token, action);
    return res.send(`
      <html>
        <body style="font-family: Arial, sans-serif; padding: 24px;">
          <h2>Access ${result.action}d</h2>
          <p>Access ${result.action}d for ${result.requestingAdminName} to workspace ${result.workspaceName}.</p>
          ${result.expiresAt ? `<p>Access expires at ${new Date(result.expiresAt).toISOString()}.</p>` : ""}
        </body>
      </html>
    `);
  } catch (error) {
    return res.status(400).send(`
      <html>
        <body style="font-family: Arial, sans-serif; padding: 24px;">
          <h2>Request Error</h2>
          <p>${error.message}</p>
        </body>
      </html>
    `);
  }
});

router.get("/api/workspace-access/my-delegated", adminAuthMiddleware, async (req, res) => {
  const items = await DelegatedAccess.find({
    adminId: req.admin._id,
    isActive: true,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .populate("workspaceId", "name")
    .populate("grantedBy", "username email")
    .sort({ createdAt: -1 })
    .lean();

  return res.json({
    success: true,
    delegatedAccess: items,
  });
});

router.get("/api/workspace-access/my-requests", adminAuthMiddleware, async (req, res) => {
  const items = await AccessRequest.find({
    requestingAdminId: req.admin._id,
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate("targetWorkspaceId", "name")
    .populate("approverAdminId", "username email")
    .lean();

  return res.json({
    success: true,
    requests: items,
  });
});

router.delete(
  "/api/workspace-access/delegated/:delegatedAccessId",
  adminAuthMiddleware,
  async (req, res) => {
    const delegatedAccess = await DelegatedAccess.findOne({
      _id: req.params.delegatedAccessId,
      adminId: req.admin._id,
      isActive: true,
      revokedAt: null,
    });

    if (!delegatedAccess) {
      return res.status(404).json({
        success: false,
        error: "Delegated access not found",
      });
    }

    delegatedAccess.isActive = false;
    delegatedAccess.revokedAt = new Date();
    await delegatedAccess.save();

    await auditService.log({
      type: "workspace_access_surrendered",
      action: "workspace_access_surrendered",
      actorId: req.admin._id.toString(),
      actorRole: req.admin.role,
      resourceType: "workspace",
      resourceId: delegatedAccess.workspaceId.toString(),
      payload: {
        workspaceId: delegatedAccess.workspaceId.toString(),
        delegatedAccessId: delegatedAccess._id.toString(),
      },
    });

    return res.json({
      success: true,
      message: "Delegated access surrendered",
    });
  },
);

export default router;
