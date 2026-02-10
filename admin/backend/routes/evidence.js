import express from "express";
import fs from "fs";
import adminAuth from "../middleware/adminAuth.js";
import { requirePermission } from "../middleware/rbac.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import AccessReason from "../models/AccessReason.js";
import AuditService from "../services/AuditService.js";
import ConfigService from "../services/ConfigService.js";

const router = express.Router();
const auditService = new AuditService();
const configService = new ConfigService();

router.post(
  "/:artifactId/request-access",
  adminAuth,
  requirePermission("EVIDENCE_VIEW"),
  async (req, res) => {
    try {
      const artifact = await EvidenceArtifact.findOne({
        artifactId: req.params.artifactId,
      }).lean();
      if (!artifact) {
        return res.status(404).json({ success: false, message: "Not found" });
      }

      const cfg = await configService.getResolved({
        orgId: artifact.org_id,
        groupId: null,
        userId: artifact.user_id,
      });
      const requiresReason =
        cfg?.admin_actions?.require_reason_for_access !== false;
      const reasonCode = req.body?.reasonCode;
      const reasonText = req.body?.reasonText || req.body?.reason;
      const reason = reasonText;
      if (requiresReason && !reason) {
        return res.status(400).json({
          success: false,
          message: "Reason for access required",
        });
      }

      if (reason) {
        await AccessReason.create({
          adminId: req.admin?._id?.toString(),
          resourceType: "evidence",
          resourceId: artifact.artifactId,
          reason: reasonText,
        });
      }

      await auditService.log({
        action: "EVIDENCE_VIEW_REQUESTED",
        actorId: req.admin?._id?.toString(),
        actorRole: req.admin?.role,
        resourceType: "evidence",
        resourceId: artifact.artifactId,
        reason: reasonText,
        payload: { reasonCode },
      });

      const buffer = fs.readFileSync(artifact.storagePath);
      res.json({
        success: true,
        artifact: {
          artifactId: artifact.artifactId,
          mimeType: artifact.mimeType,
          sizeBytes: artifact.sizeBytes,
          redacted: artifact.redacted,
          ocr: artifact.ocr,
        },
        data: buffer.toString("base64"),
      });
    } catch (error) {
      res.status(500).json({ success: false, message: "Evidence view failed" });
    }
  }
);

export default router;
