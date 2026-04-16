import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { inngest } from "../inngest/functions.js";
import guardModeService from "../services/guardModeService.js";

const router = express.Router();
const INTERNAL_SECRET = process.env.GUARD_MODE_INTERNAL_SECRET || process.env.AGENT_SECRET || "adminview-agent-2026";

const allowGuardModeRead = (req, res, next) => {
  const internalSecret = req.get("X-Internal-Secret");
  if (internalSecret && internalSecret === INTERNAL_SECRET) {
    req.guardModeInternal = true;
    return next();
  }
  return adminAuthMiddleware(req, res, next);
};

router.get("/status", allowGuardModeRead, async (_req, res) => {
  try {
    const [config, recentEvents] = await Promise.all([
      guardModeService.getConfig(),
      guardModeService.listRecentEvents(10),
    ]);
    return res.json({ success: true, config, recentEvents });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/config", adminAuthMiddleware, async (req, res) => {
  try {
    const config = await guardModeService.updateConfig(req.body || {});
    return res.json({ success: true, config });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/manual-toggle", adminAuthMiddleware, async (req, res) => {
  try {
    const activate = Boolean(req.body?.activate);
    const config = await guardModeService.setManualOverride(activate);
    await inngest.send({
      name: "admin/guard-mode.toggled",
      data: {
        activatedBy: "manual",
        isActive: activate,
        timestamp: new Date().toISOString(),
        changedBy: req.admin?.email || req.admin?.name || "admin",
      },
    });
    return res.json({ success: true, config });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
