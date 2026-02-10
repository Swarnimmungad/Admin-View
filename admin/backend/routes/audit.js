import express from "express";
import adminAuth from "../middleware/adminAuth.js";
import { requirePermission } from "../middleware/rbac.js";
import AuditLog from "../models/AuditLog.js";

const router = express.Router();

router.get(
  "/",
  adminAuth,
  requirePermission(["CASE_VIEW", "MONITORING_VIEW"]),
  async (req, res) => {
    try {
      const {
        action,
        actorId,
        resourceType,
        from,
        to,
        page = 1,
        limit = 50,
      } = req.query;

      const query = {};
      if (action) query.action = action;
      if (actorId) query.actorId = actorId;
      if (resourceType) query.resourceType = resourceType;
      if (from || to) {
        query.at = {};
        if (from) query.at.$gte = new Date(from);
        if (to) query.at.$lte = new Date(to);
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
