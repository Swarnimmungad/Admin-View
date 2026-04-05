import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { inngest, runThreatDetectedWorkflows } from "../inngest/functions.js";
import AccessRequestService from "../services/AccessRequestService.js";
import Workspace from "../models/Workspace.js";

const router = express.Router();

router.post("/fire-breach", adminAuthMiddleware, async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      error: "Test endpoints disabled in production",
    });
  }

  try {
    const { employeeId, sessionId, itsScore } = req.body || {};
    if (!employeeId || !sessionId || typeof itsScore !== "number") {
      return res.status(400).json({
        success: false,
        error: "employeeId, sessionId, and numeric itsScore are required",
      });
    }

    const eventData = {
      employeeId,
      sessionId,
      itsScore,
      timestamp: new Date().toISOString(),
    };

    if ((process.env.NODE_ENV || "development") !== "production") {
      setTimeout(() => {
        runThreatDetectedWorkflows(eventData).catch((error) => {
          console.error("[AdminTest] local workflow execution failed:", error.message);
        });
      }, 0);
    } else {
      await inngest.send({
        name: "admin/threat.detected",
        data: eventData,
      });
    }

    return res.json({
      success: true,
      status: "event_fired",
      employeeId,
      sessionId,
      itsScore,
    });
  } catch (error) {
    console.error("[AdminTest] fire-breach failed:", error.message);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/get-access-token", adminAuthMiddleware, async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      error: "Test endpoints disabled in production",
    });
  }

  try {
    const { requestId } = req.body || {};
    if (!requestId) {
      return res.status(400).json({
        success: false,
        error: "requestId is required",
      });
    }

    const approvalToken = await AccessRequestService.getTokenForTest(requestId);
    return res.json({
      success: true,
      approvalToken,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/get-workspace-id", adminAuthMiddleware, async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      error: "Test endpoints disabled in production",
    });
  }

  try {
    const { primaryAdminEmail, workspaceName } = req.body || {};
    const query = {};
    if (workspaceName) {
      query.name = workspaceName;
    }
    if (primaryAdminEmail) {
      const AdminUser = (await import("../models/AdminUser.js")).default;
      const admin = await AdminUser.findOne({ email: primaryAdminEmail }).lean();
      if (!admin) {
        return res.status(404).json({
          success: false,
          error: "Admin not found",
        });
      }
      query.primaryAdminId = admin._id;
    }

    const workspace = await Workspace.findOne(query).lean();
    if (!workspace) {
      return res.status(404).json({
        success: false,
        error: "Workspace not found",
      });
    }

    return res.json({
      success: true,
      workspaceId: workspace._id,
      workspace,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/workspace-id", adminAuthMiddleware, async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      error: "Test endpoints disabled in production",
    });
  }

  try {
    const { name } = req.query || {};
    if (!name || typeof name !== "string") {
      return res.status(400).json({
        success: false,
        error: "name query parameter is required",
      });
    }

    const workspace = await Workspace.findOne({ name }).lean();
    return res.json({
      success: true,
      workspaceId: workspace?._id || null,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

export default router;
