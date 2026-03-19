import express from "express";
import adminAuth from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import { requirePermission } from "../middleware/rbac.js";
import AuditLog from "../models/AuditLog.js";

const router = express.Router();
router.use(adminAuth, workspaceScope);

router.get(
  "/",
  adminAuth,
  requirePermission(["CASE_VIEW", "MONITORING_VIEW"]),
  async (req, res) => {
    try {
      const {
        action,
        type,
        actorId,
        resourceType,
        sessionId,
        from,
        to,
        page = 1,
        limit = 50,
      } = req.query;

      const query = {};
      if (action) query.action = action;
      if (type) query.type = type;
      if (actorId) query.actorId = actorId;
      if (resourceType) query.resourceType = resourceType;
      if (sessionId) {
        query.$or = [{ resourceId: sessionId }, { "payload.sessionId": sessionId }];
      }
      if (from || to) {
        query.at = {};
        if (from) query.at.$gte = new Date(from);
        if (to) query.at.$lte = new Date(to);
      }
      const allowedWorkspaceIds = req.allowedWorkspaceIds;
      if (allowedWorkspaceIds?.length) {
        query.$and = [
          ...(query.$and || []),
          {
            $or: [
              { "payload.workspaceId": { $in: allowedWorkspaceIds } },
              { "payload.targetWorkspaceId": { $in: allowedWorkspaceIds } },
              { resourceId: { $in: allowedWorkspaceIds } },
              {
                $and: [
                  { type: { $in: ["workflow_threat_detected"] } },
                  { actorId: { $in: [req.admin._id.toString(), "system"] } },
                ],
              },
            ],
          },
        ];
      }

      const pageNum = Math.max(1, Number(page) || 1);
      const limitNum = Math.min(200, Math.max(1, Number(limit) || 50));

      const [items, total] = await Promise.all([
        AuditLog.find(query)
          .sort({ at: -1 })
          .skip((pageNum - 1) * limitNum)
          .limit(limitNum)
          .lean(),
        AuditLog.countDocuments(query),
      ]);

      return res.json({
        success: true,
        items,
        total,
        page: pageNum,
        limit: limitNum,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Failed to load audit logs",
      });
    }
  }
);

export default router;
