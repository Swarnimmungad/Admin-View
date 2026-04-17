import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import BehavioralGraph from "../models/BehavioralGraph.js";
import CollusionAlert from "../models/CollusionAlert.js";

const router = express.Router();

router.get("/graph/latest", adminAuthMiddleware, async (_req, res) => {
  try {
    const snapshot = await BehavioralGraph.findOne().sort({ timestamp: -1, createdAt: -1 }).lean();
    return res.json({ success: true, snapshot: snapshot || null });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/alerts", adminAuthMiddleware, async (_req, res) => {
  try {
    const alerts = await CollusionAlert.find().sort({ timestamp: -1 }).limit(20).lean();
    return res.json({ success: true, alerts });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/alerts/:alertId/resolve", adminAuthMiddleware, async (req, res) => {
  try {
    const alert = await CollusionAlert.findOneAndUpdate(
      { alertId: req.params.alertId },
      {
        $set: {
          resolvedByAdmin: true,
          resolvedAt: new Date(),
        },
      },
      { new: true },
    ).lean();

    if (!alert) {
      return res.status(404).json({ success: false, message: "Collusion alert not found" });
    }

    return res.json({ success: true, alert });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;

