import express from "express";
import adminAuth from "../middleware/adminAuth.js";
import { requirePermission } from "../middleware/rbac.js";
import Case from "../models/Case.js";
import Event from "../models/Event.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import AuditService from "../services/AuditService.js";
import GeminiSummaryService from "../services/GeminiSummaryService.js";

const router = express.Router();
const auditService = new AuditService();
const geminiSummaryService = new GeminiSummaryService();

router.get(
  "/",
  adminAuth,
  requirePermission("CASE_VIEW"),
  async (req, res) => {
    try {
      const { status, severity, userId, orgId, page = 1, limit = 20 } =
        req.query;
      const query = {};
      if (status) query.status = status;
      if (severity) query.severity = severity;
      if (userId) query.user_id = userId;
      if (orgId) query.org_id = orgId;

      const items = await Case.find(query)
        .sort({ createdAt: -1 })
        .skip((Number(page) - 1) * Number(limit))
        .limit(Number(limit))
        .lean();

      const total = await Case.countDocuments(query);

      res.json({ success: true, items, total });
    } catch (error) {
      res.status(500).json({ success: false, message: "Failed to list cases" });
    }
  }
);

router.get(
  "/:id",
  adminAuth,
  requirePermission("CASE_VIEW"),
  async (req, res) => {
    try {
      const caseItem = await Case.findOne({ caseId: req.params.id }).lean();
      if (!caseItem) {
        return res.status(404).json({ success: false, message: "Not found" });
      }
      const events = await Event.find({
        event_id: { $in: caseItem.events || [] },
      })
        .sort({ ts: 1 })
        .lean();
      const evidence = await EvidenceArtifact.find({
        artifactId: { $in: caseItem.evidence || [] },
      }).lean();
      let aiSummary = caseItem.aiSummary || null;
      if (!aiSummary?.summary) {
        const generated = await geminiSummaryService.summarizeCase(
          caseItem,
          events
        );
        if (generated) {
          aiSummary = { ...generated, updatedAt: new Date() };
          await Case.updateOne(
            { caseId: req.params.id },
            { $set: { aiSummary } }
          );
        }
      }

      res.json({ success: true, case: caseItem, events, evidence, aiSummary });
    } catch (error) {
      res.status(500).json({ success: false, message: "Failed to load case" });
    }
  }
);

router.post(
  "/:id/actions",
  adminAuth,
  requirePermission("CASE_ACTION"),
  async (req, res) => {
    try {
      const { action, reason, outcome } = req.body;
      const caseItem = await Case.findOne({ caseId: req.params.id });
      if (!caseItem) {
        return res.status(404).json({ success: false, message: "Not found" });
      }

      if (action === "acknowledge") caseItem.status = "acknowledged";
      if (action === "escalate") caseItem.status = "escalated";
      if (action === "close") caseItem.status = "closed";
      if (outcome) caseItem.outcome = outcome;

      caseItem.actions.push({
        action,
        actorId: req.admin?._id?.toString(),
        reason,
        at: new Date(),
      });
      await caseItem.save();

      await auditService.log({
        action: "case_action",
        actorId: req.admin?._id?.toString(),
        actorRole: req.admin?.role,
        resourceType: "case",
        resourceId: caseItem.caseId,
        reason,
        payload: { action, outcome },
      });

      res.json({ success: true, case: caseItem });
    } catch (error) {
      res.status(500).json({ success: false, message: "Case action failed" });
    }
  }
);

export default router;
