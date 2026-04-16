import express from "express";
import adminAuth from "../middleware/adminAuth.js";
import { requirePermission } from "../middleware/rbac.js";
import ConfigService from "../services/ConfigService.js";
import AdminKafkaPublisher from "../services/AdminKafkaPublisher.js";
import AuditService from "../services/AuditService.js";

const router = express.Router();
const configService = new ConfigService();
const kafkaPublisher = new AdminKafkaPublisher();
const auditService = new AuditService();

router.get(
  "/",
  adminAuth,
  requirePermission(["CONFIG_MANAGE", "MONITORING_VIEW"]),
  async (req, res) => {
    try {
      const resolved = await configService.getResolved({
        orgId: req.query.orgId || "default",
        groupId: req.query.groupId || null,
        userId: req.query.userId || null,
      });
      res.json({ success: true, config: resolved });
    } catch (error) {
      res.status(500).json({ success: false, message: "Config load failed" });
    }
  }
);

router.put(
  "/",
  adminAuth,
  requirePermission(["CONFIG_MANAGE", "MONITORING_VIEW"]),
  async (req, res) => {
    try {
      const { scope = "global", scopeId = "global", config } = req.body;
      if (!config) {
        return res.status(400).json({
          success: false,
          message: "Config payload required",
        });
      }
      const updated = await configService.upsert(
        scope,
        scopeId,
        config,
        req.admin?._id?.toString()
      );
      await kafkaPublisher.publishConfig(scope, scopeId, config);
      await auditService.log({
        action: "config_updated",
        actorId: req.admin?._id?.toString(),
        actorRole: req.admin?.role,
        resourceType: "config",
        resourceId: `${scope}:${scopeId}`,
        payload: { scope, scopeId },
      });
      res.json({ success: true, config: updated });
    } catch (error) {
      res.status(500).json({ success: false, message: "Config update failed" });
    }
  }
);

export default router;
