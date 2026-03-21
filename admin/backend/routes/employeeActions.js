import express from "express";
import axios from "axios";
import mongoose from "mongoose";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import ConfigService from "../services/ConfigService.js";
import AuditService from "../services/AuditService.js";
import DataSyncService from "../services/DataSync.js";
import { inngest } from "../inngest/functions.js";
import {
  lockEmployee,
  terminateEmployee,
} from "../services/employeeActions.js";
import { ensureEmployeeWorkspaceAccess } from "../services/workspaceQueries.js";

const router = express.Router();
const configService = new ConfigService();
const auditService = new AuditService();
const dataSyncService = new DataSyncService();
const AGENT_TIMEOUT = Number(process.env.AGENT_TIMEOUT_MS || 5000);
const AGENT_SECRET =
  process.env.AGENT_SECRET || "adminview-agent-2026";
router.use(adminAuthMiddleware, workspaceScope);

const normalizeAlertSeverity = (severity) => {
  const value = String(severity || "medium").toLowerCase();
  if (value === "warning") return "medium";
  if (["low", "medium", "high", "critical"].includes(value)) return value;
  return "medium";
};

const waitForEmployeeModel = async () => {
  while (!dataSyncService.employeeModels.Employee) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return dataSyncService.employeeModels.Employee;
};

const isAgentUnavailableError = (error) =>
  error?.code === "AGENT_NOT_REGISTERED" ||
  error?.code === "ECONNREFUSED" ||
  error?.code === "ETIMEDOUT" ||
  error?.code === "ECONNABORTED" ||
  error?.code === "ECONNRESET" ||
  error?.response?.status === 404 ||
  error?.response?.status === 501;

async function getAgentUrl(employeeId) {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      return `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;
    }

    const session = await db.collection("sessions").findOne(
      { employeeId, status: "active" },
      {
        sort: { startTime: -1 },
        projection: { agentIp: 1, agentPort: 1 },
      }
    );

    if (session?.agentIp) {
      return `http://${session.agentIp}:${session.agentPort || 17777}`;
    }

    return `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;
  } catch (err) {
    console.error("[AdminActions] getAgentUrl failed:", err.message);
    return `http://${process.env.AGENT_DEFAULT_HOST || "127.0.0.1"}:${process.env.AGENT_DEFAULT_PORT || 17777}`;
  }
}

const logAdminAction = async ({ req, employeeId, action, reason, payload = {} }) => {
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
      ? "Desktop agent is not reachable on the employee machine. Ensure the agent is running."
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
    const { message, severity = "warning" } = req.body;
    const normalizedSeverity = normalizeAlertSeverity(severity);
    const adminId = req.admin._id;
    const db = mongoose.connection.db;
    const Employee = await waitForEmployeeModel();
    const employee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );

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
    if (!employee) {
      return res.status(404).json({
        success: false,
        error: "Employee not found",
      });
    }

    const alert = new SystemAlert({
      alertId: `ADMIN-${Date.now()}`,
      severity: normalizedSeverity,
      category: "suspicious-activity",
      employeeId,
      workspaceId: employee.workspaceId,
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

    const adminAlert = {
      employeeId,
      workspaceId: employee.workspaceId,
      message: message.trim(),
      severity: normalizedSeverity,
      sentBy: req.admin?.email || "admin",
      sentAt: new Date(),
      read: false,
      _id: new mongoose.Types.ObjectId(),
    };
    await db.collection("adminAlerts").insertOne(adminAlert);
    console.log(`[AdminActions] Alert saved to DB for ${employeeId}`);

    let agentResponse = null;
    try {
      const agentUrl = await getAgentUrl(employeeId);
      await axios.post(
        `${agentUrl}/action/alert`,
        {
          employeeId,
          message: message.trim(),
          severity: normalizedSeverity,
          initiatedBy: req.admin?.email,
        },
        { timeout: 3000 }
      );
      agentResponse = { delivered: true };
      console.log(`[AdminActions] Alert also sent to agent at ${agentUrl}`);
    } catch (agentErr) {
      console.warn("[AdminActions] Agent push failed (non-critical):", agentErr.message);
    }

    await logAdminAction({
      req,
      employeeId,
      action: "send_alert",
      reason: message.trim(),
      payload: {
        alertId: adminAlert._id.toString(),
        severity: normalizedSeverity,
        agentResponse,
      },
    });

    return res.json({
      success: true,
      message: "Alert sent to employee",
      alertId: adminAlert._id.toString(),
      severity: normalizedSeverity,
      result: agentResponse,
    });
  } catch (error) {
    console.error("[AdminActions] Alert failed:", error.message);
    return res.status(500).json({
      success: false,
      error: `Alert failed: ${error.message}`,
    });
  }
};

router.post("/alert/:employeeId", adminAuthMiddleware, sendAlertHandler);
router.post("/send-alert/:employeeId", adminAuthMiddleware, sendAlertHandler);

router.post(
  "/block-access/:employeeId",
  adminAuthMiddleware,
  enforceSensitiveAction,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { reason = "Security concern" } = req.body;
      const adminId = req.admin._id;
      const Employee = await waitForEmployeeModel();
      const employee = await ensureEmployeeWorkspaceAccess(
        Employee,
        employeeId,
        req.allowedWorkspaceIds,
      );
      if (!employee) {
        return res.status(404).json({
          success: false,
          error: "Employee not found",
        });
      }

      const alert = new SystemAlert({
        alertId: `BLOCK-${Date.now()}`,
        severity: "high",
        category: "system-breach",
        employeeId,
        workspaceId: employee.workspaceId,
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

router.post("/employee/:employeeId/action", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { sessionId = "", itsScore, action = "threat.detected" } = req.body || {};
    const Employee = await waitForEmployeeModel();
    const employee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );

    if (!employee) {
      return res.status(404).json({
        success: false,
        error: "Employee not found",
      });
    }

    const numericScore = Number(
      itsScore ?? employee?.itsScore?.current ?? employee?.currentITSScore ?? 0,
    );
    await inngest.send({
      name: "admin/threat.detected",
      data: {
        employeeId,
        sessionId,
        itsScore: Number.isFinite(numericScore) ? numericScore : 0,
        action,
        triggeredBy: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
        workspaceId: employee.workspaceId?.toString?.() || String(employee.workspaceId || ""),
        timestamp: new Date().toISOString(),
      },
    });

    return res.json({
      success: true,
      message: "Threat workflow triggered",
      employeeId,
      sessionId,
    });
  } catch (error) {
    console.error("[AdminActions] threat workflow trigger failed:", error.message);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/lock/:employeeId", adminAuthMiddleware, enforceSensitiveAction, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const reason = req.body?.reason || "Admin initiated lock screen request";
    const Employee = await waitForEmployeeModel();
    const employee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );
    if (!employee) {
      return res.status(404).json({
        success: false,
        error: "Employee not found",
      });
    }
    const agentUrl = await getAgentUrl(employeeId);

    console.log(`[AdminActions] Sending lock to ${agentUrl}`);
    const response = await axios.post(
      `${agentUrl}/action/lock`,
      { employeeId, initiatedBy: req.admin?.email },
      {
        timeout: AGENT_TIMEOUT,
        headers: {
          "X-Agent-Secret": AGENT_SECRET,
        },
      }
    );

    await logAdminAction({
      req,
      employeeId,
      action: "lock_screen",
      reason,
      payload: { agentResponse: response.data },
    });

    return res.json({
      success: true,
      message: response.data?.dryRun
        ? "Lock command acknowledged in development mode (agent dry run)"
        : "Lock command sent",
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

router.post(
  "/shutdown/:employeeId",
  adminAuthMiddleware,
  enforceSensitiveAction,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { reason = "Security protocol", delay = 30 } = req.body;
      const adminId = req.admin._id;
      const Employee = await waitForEmployeeModel();
      const employee = await ensureEmployeeWorkspaceAccess(
        Employee,
        employeeId,
        req.allowedWorkspaceIds,
      );
      if (!employee) {
        return res.status(404).json({
          success: false,
          error: "Employee not found",
        });
      }
      const agentUrl = await getAgentUrl(employeeId);

      const alert = new SystemAlert({
        alertId: `SHUTDOWN-${Date.now()}`,
        severity: "critical",
        category: "system-breach",
        employeeId,
        workspaceId: employee.workspaceId,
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

      console.log(`[AdminActions] Sending shutdown to ${agentUrl}`);
      const response = await axios.post(
        `${agentUrl}/action/shutdown`,
        {
          employeeId,
          delay,
          initiatedBy: req.admin?.email,
        },
        {
          timeout: AGENT_TIMEOUT,
          headers: {
            "X-Agent-Secret": AGENT_SECRET,
          },
        }
      );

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
        message: response.data?.dryRun
          ? "Shutdown acknowledged in development mode (agent dry run)"
          : "Shutdown scheduled",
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
