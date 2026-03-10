import express from "express";
import axios from "axios";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import ConfigService from "../services/ConfigService.js";
import AuditService from "../services/AuditService.js";
import DataSyncService from "../services/DataSync.js";

const router = express.Router();
import {
  lockEmployee,
  terminateEmployee
} from "../services/employeeActions.js";

const configService = new ConfigService();
const auditService = new AuditService();
const dataSyncService = new DataSyncService();
const AGENT_TIMEOUT = Number(process.env.AGENT_TIMEOUT_MS || 5000);

const isAgentUnavailableError = (error) =>
  error?.code === "AGENT_NOT_REGISTERED" ||
  error?.code === "ECONNREFUSED" ||
  error?.code === "ETIMEDOUT" ||
  error?.code === "ECONNABORTED" ||
  error?.response?.status === 404 ||
  error?.response?.status === 501;

const waitForDataSync = () =>
  new Promise((resolve) => {
    const checkReady = () => {
      if (dataSyncService.employeeModels.Session) {
        resolve(true);
      } else {
        setTimeout(checkReady, 100);
      }
    };
    checkReady();
  });

const getAgentUrl = async (employeeId) => {
  await waitForDataSync();
  const Session = dataSyncService.employeeModels.Session;
  const session = await Session.findOne(
    { employeeId, status: "active" },
    { agentIp: 1, agentPort: 1 }
  )
    .sort({ startTime: -1 })
    .lean();

  if (!session?.agentIp) return null;
  return `http://${session.agentIp}:${session.agentPort || 17777}`;
};

const postAgentAction = async (employeeId, path, payload) => {
  const agentUrl = await getAgentUrl(employeeId);
  if (!agentUrl) {
    const error = new Error(
      "Desktop agent not registered. Agent must be running on employee machine."
    );
    error.code = "AGENT_NOT_REGISTERED";
    throw error;
  }
  return axios.post(`${agentUrl}${path}`, payload, { timeout: AGENT_TIMEOUT });
};

const logAdminAction = async ({
  req,
  employeeId,
  action,
  reason,
  payload = {},
}) => {
  await auditService.log({
    action,
    actorId: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
    actorRole: req.admin?.role,
    resourceType: "employee",
    resourceId: employeeId,
    reason,
    payload,
  });
};

const handleAgentFailure = async ({ err, res, req, employeeId, action, reason }) => {
  const agentOffline = isAgentUnavailableError(err);

  await logAdminAction({
    req,
    employeeId,
    action,
    reason,
    payload: {
      status: agentOffline ? "agent_offline" : "failed",
      error: err.message,
    },
  });

  return res.status(agentOffline ? 503 : 500).json({
    success: false,
    error: agentOffline
      ? err.code === "AGENT_NOT_REGISTERED"
        ? "Desktop agent not registered. Agent must be running on employee machine."
        : "Agent is not responding on employee machine"
      : `Action failed: ${err.message}`,
    agentOffline,
  });
};

const enforceSensitiveAction = async (req, res, next) => {
  try {
    const cfg = await configService.getResolved({
      orgId: req.admin?.orgId || "default",
      groupId: null,
      userId: null,
    });
    if (cfg?.admin_actions?.require_reason_for_access && !req.body.reason) {
      return res.status(400).json({
        success: false,
        message: "Reason for access required",
      });
    }
    if (cfg?.admin_actions?.lock_device_requires_2step && !req.body.confirm) {
      return res.status(409).json({
        success: false,
        message: "Confirmation required",
        requiresConfirmation: true,
      });
    }
    if (
      cfg?.admin_actions?.lock_device_requires_2person &&
      !req.body.secondApproverId
    ) {
      return res.status(409).json({
        success: false,
        message: "Second approver required",
        requiresSecondApprover: true,
      });
    }
    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to validate admin action",
    });
  }
};
const sendAlertHandler = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { message, severity = "medium" } = req.body;
    const adminId = req.admin._id;

    if (!message || typeof message !== "string" || message.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: "Alert message is required",
      });
    }

    if (message.trim().length > 500) {
      return res.status(400).json({
        success: false,
        error: "Message too long (max 500 characters)",
      });
    }

    const alert = new SystemAlert({
      alertId: `ADMIN-${Date.now()}`,
      severity,
      category: "suspicious-activity",
      employeeId,
      title: "Admin Alert",
      description: message.trim(),
      status: "new",
      adminAction: {
        actionType: "send_alert",
        triggeredBy: adminId,
        timestamp: new Date(),
      },
    });

    await alert.save();

    const response = await postAgentAction(employeeId, "/action/alert", {
      employeeId,
      message: message.trim(),
    });

    await logAdminAction({
      req,
      employeeId,
      action: "send_alert",
      reason: message.trim(),
      payload: {
        alertId: alert.alertId,
        severity,
        agentResponse: response.data,
      },
    });

    return res.json({
      success: true,
      message: "Alert message displayed on employee screen",
      alertId: alert.alertId,
      result: response.data,
    });
  } catch (error) {
    return handleAgentFailure({
      err: error,
      res,
      req,
      employeeId: req.params.employeeId,
      action: "send_alert",
      reason: req.body?.message,
    });
  }
};

// Admin sends alert to specific employee
router.post("/alert/:employeeId", adminAuthMiddleware, sendAlertHandler);
router.post("/send-alert/:employeeId", adminAuthMiddleware, sendAlertHandler);

// Admin blocks employee access
router.post(
  "/block-access/:employeeId",
  adminAuthMiddleware,
  enforceSensitiveAction,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { reason = "Security concern" } = req.body;
      const adminId = req.admin._id;

      // Create blocking record
      const alert = new SystemAlert({
        alertId: `BLOCK-${Date.now()}`,
        severity: "high",
        category: "system-breach",
        employeeId,
        title: "Access Blocked by Admin",
        description: `Access blocked: ${reason}`,
        status: "resolved",
        adminAction: {
          actionType: "block-access",
          triggeredBy: adminId,
          timestamp: new Date(),
          details: { reason },
        },
      });

      await alert.save();

      await auditService.log({
        action: "block_access",
        actorId: adminId.toString(),
        actorRole: req.admin?.role,
        resourceType: "employee",
        resourceId: employeeId,
        reason,
      });

      // TODO: Send block command to employee system
      // This would disable employee's system access

      res.json({
        success: true,
        message: "Employee access blocked successfully",
        alertId: alert.alertId,
      });
    } catch (error) {
      console.error("Block access error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to block access",
      });
    }
  }
);
router.post("/employee/lock", lockEmployee);
router.post("/employee/terminate", terminateEmployee);

router.post("/lock/:employeeId", adminAuthMiddleware, enforceSensitiveAction, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const reason = req.body?.reason || "Admin initiated lock screen request";

    const response = await postAgentAction(employeeId, "/action/lock", { employeeId });

    await logAdminAction({
      req,
      employeeId,
      action: "lock_screen",
      reason,
      payload: { agentResponse: response.data },
    });

    return res.json({
      success: true,
      message: "Lock command sent to employee workstation",
      result: response.data,
    });
  } catch (error) {
    return handleAgentFailure({
      err: error,
      res,
      req,
      employeeId: req.params.employeeId,
      action: "lock_screen",
      reason: req.body?.reason,
    });
  }
});
// Admin shuts down employee PC
router.post(
  "/shutdown/:employeeId",
  adminAuthMiddleware,
  enforceSensitiveAction,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { reason = "Security protocol" } = req.body;
      const adminId = req.admin._id;

      const alert = new SystemAlert({
        alertId: `SHUTDOWN-${Date.now()}`,
        severity: "critical",
        category: "system-breach",
        employeeId,
        title: "System Shutdown by Admin",
        description: `System shutdown initiated: ${reason}`,
        status: "resolved",
        adminAction: {
          actionType: "shutdown",
          triggeredBy: adminId,
          timestamp: new Date(),
          details: { reason },
        },
      });

      await alert.save();

      const response = await postAgentAction(employeeId, "/action/shutdown", { employeeId });

      await logAdminAction({
        req,
        employeeId,
        action: "shutdown",
        reason,
        payload: {
          alertId: alert.alertId,
          agentResponse: response.data,
        },
      });

      res.json({
        success: true,
        message: "Shutdown scheduled — employee has 30 seconds",
        alertId: alert.alertId,
        result: response.data,
      });
    } catch (error) {
      return handleAgentFailure({
        err: error,
        res,
        req,
        employeeId: req.params.employeeId,
        action: "shutdown",
        reason: req.body?.reason,
      });
    }
  }
);

// Get admin action history
router.get("/history/:employeeId", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;

    const actions = await SystemAlert.find({
      employeeId,
      "adminAction.actionType": { $exists: true },
    })
      .sort({ "adminAction.timestamp": -1 })
      .populate("adminAction.triggeredBy", "username role");

    res.json({
      success: true,
      data: actions,
    });
  } catch (error) {
    console.error("Action history error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch action history",
    });
  }
});

export default router;
