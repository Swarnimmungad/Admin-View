import express from "express";
import adminAuth from "../middleware/adminAuth.js";
import { requirePermission } from "../middleware/rbac.js";
import DriftMetric from "../models/DriftMetric.js";
import AlertMetric from "../models/AlertMetric.js";

const router = express.Router();

router.get(
  "/drift",
  adminAuth,
  requirePermission("MONITORING_VIEW"),
  async (req, res) => {
    try {
      const items = await DriftMetric.find({})
        .sort({ computedAt: -1 })
        .limit(100)
        .lean();
      res.json({ success: true, items });
    } catch (error) {
      res.status(500).json({ success: false, message: "Drift load failed" });
    }
  }
);

router.get(
  "/alert-fatigue",
  adminAuth,
  requirePermission("MONITORING_VIEW"),
  async (req, res) => {
    try {
      const items = await AlertMetric.find({})
        .sort({ date: -1 })
        .limit(100)
        .lean();
      res.json({ success: true, items });
    } catch (error) {
      res
        .status(500)
        .json({ success: false, message: "Alert metrics load failed" });
    }
  }
);

export default router;
