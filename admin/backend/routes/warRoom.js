import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { getWarRoomOrgThreatLevel, getWarRoomSnapshot } from "../services/warRoomService.js";

const router = express.Router();
router.use(adminAuthMiddleware);

router.get("/snapshot", async (req, res) => {
  try {
    const snapshot = await getWarRoomSnapshot();
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true, ...snapshot });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to load war room snapshot",
      error: error.message,
    });
  }
});

router.get("/org-threat-level", async (req, res) => {
  try {
    const threat = await getWarRoomOrgThreatLevel();
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true, ...threat });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to load organisation threat level",
      error: error.message,
    });
  }
});

export default router;
