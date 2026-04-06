import express from "express";
import axios from "axios";
import crypto from "crypto";
import mongoose from "mongoose";
import SystemAlert from "../models/SystemAlerts.js";
import { LockCode } from "../models/LockCode.js";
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

async function resolveEmployeeForAction(req, employeeId) {
  const Employee = await waitForEmployeeModel();
  return ensureEmployeeWorkspaceAccess(
    Employee,
    employeeId,
    req.allowedWorkspaceIds,
  );
}

async function sendAgentCommand(employeeId, path, payload) {
  const agentUrl = await getAgentUrl(employeeId);
  const response = await axios.post(
    `${agentUrl}${path}`,
    payload,
    {
      timeout: AGENT_TIMEOUT,
      headers: {
        "X-Agent-Secret": AGENT_SECRET,
        "Content-Type": "application/json",
      },
    },
  );

  return {
    agentUrl,
    data: response.data,
  };
}

async function syncEmployeeSessionState(path, payload) {
  try {
    await axios.post(
      `${process.env.EMPLOYEE_BACKEND_URL || "http://localhost:5000"}${path}`,
      payload,
      {
        timeout: AGENT_TIMEOUT,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  } catch (error) {
    console.warn("[AdminActions] Session state sync failed:", error.message);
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

const sendLockCodeEmail = async ({ to, employeeId, code, reason }) => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) {
    return { skipped: true };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL || "AdminView <onboarding@resend.dev>",
      to: [to],
      subject: `AdminView unlock code for ${employeeId}`,
      html: `
        <html>
          <body style="font-family: Arial, sans-serif; line-height: 1.6;">
            <h2>AdminView Employee Lock Code</h2>
            <p><strong>Employee:</strong> ${employeeId}</p>
            <p><strong>Reason:</strong> ${reason}</p>
            <p>Use this code to unlock the employee workstation:</p>
            <div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:16px 0;color:#2563eb;">
              ${code}
            </div>
            <p>This code is the primary unlock path. Use admin emergency unlock only if the code is lost or the situation is urgent.</p>
          </body>
        </html>
      `,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    console.warn("[AdminActions] Lock code email failed:", body);
    return { skipped: true, status: response.status, error: body };
  }

  return response.json().catch(() => ({}));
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
        {
          timeout: 3000,
          headers: {
            "X-Agent-Secret": AGENT_SECRET,
          },
        }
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

router.get("/employee/:employeeId/lock-status", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const employee = await resolveEmployeeForAction(req, employeeId);
    const Session = dataSyncService.employeeModels.Session;

    if (!employee) {
      return res.status(404).json({
        success: false,
        error: "Employee not found",
      });
    }

    const activeLock = await LockCode.findOne({
      employeeId: employee._id,
      isUsed: false,
    }).sort({ createdAt: -1 });

    const lockedSession = Session
      ? await Session.findOne({
          employeeId,
          status: "locked",
        })
          .select("_id")
          .lean()
      : null;

    if (activeLock && !lockedSession) {
      await LockCode.updateMany(
        {
          employeeId: employee._id,
          isUsed: false,
        },
        {
          $set: {
            isUsed: true,
            usedAt: new Date(),
            unlockedBy: "code",
          },
        },
      );

      return res.json({
        success: true,
        isLocked: false,
        lockCodeId: null,
      });
    }

    return res.json({
      success: true,
      isLocked: Boolean(activeLock && lockedSession),
      lockCodeId: activeLock?._id || null,
    });
  } catch (error) {
    console.error("[AdminActions] lock-status failed:", error.message);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/employee/:employeeId/action", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const {
      sessionId = "",
      itsScore,
      action = "threat.detected",
      reason = "",
      message = "",
      severity = "warning",
    } = req.body || {};
    const employee = await resolveEmployeeForAction(req, employeeId);

    if (!employee) {
      return res.status(404).json({
        success: false,
        error: "Employee not found",
      });
    }

    const trimmedReason = String(reason || "").trim();
    const numericScore = Number(
      itsScore ?? employee?.itsScore?.current ?? employee?.currentITSScore ?? 0,
    );
    const latestScore =
      employee?.itsScore?.history?.[employee?.itsScore?.history.length - 1] || null;

    if (action === "lock") {
      if (trimmedReason.length < 5) {
        return res.status(400).json({
          success: false,
          error: "Lock reason is required (minimum 5 characters)",
        });
      }

      await LockCode.updateMany(
        { employeeId: employee._id, isUsed: false },
        { $set: { isUsed: true, usedAt: new Date(), unlockedBy: "admin" } },
      );

      const code = crypto.randomInt(100000, 1000000).toString();
      const lockCode = await LockCode.create({
        employeeId: employee._id,
        code,
        issuedBy: req.admin._id,
        issuedByEmail: req.admin.email || "",
        reason: trimmedReason,
      });

      let agentOnline = true;
      let agentResult = { queued: true };
      try {
        const response = await sendAgentCommand(employeeId, "/action/lock", {
          employeeId,
          unlockCode: code,
          lockReason: trimmedReason,
          initiatedBy: req.admin?.email,
        });
        agentResult = response.data || agentResult;
      } catch (err) {
        agentOnline = false;
        if (!isAgentUnavailableError(err)) throw err;
      }

      await syncEmployeeSessionState("/api/internal/session/lock", {
        employeeId,
        reason: trimmedReason,
      });

      await inngest.send({
        name: "admin/threat.detected",
        data: {
          employeeId,
          sessionId: latestScore?.sessionId || sessionId || `lock_${Date.now()}`,
          itsScore: Number.isFinite(numericScore) ? numericScore : 0,
          triggeredBy: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
          workspaceId:
            employee.workspaceId?.toString?.() || String(employee.workspaceId || "unknown"),
          timestamp: new Date().toISOString(),
          manualAction: "lock",
          unlockCode: code,
          lockReason: trimmedReason,
        },
      });

      await auditService.log({
        type: "employee_locked",
        action: "employee_locked",
        actorId: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
        actorRole: req.admin?.role,
        resourceType: "employee",
        resourceId: employeeId,
        reason: trimmedReason,
        payload: {
          lockCodeId: lockCode._id.toString(),
          workspaceId: employee.workspaceId?.toString?.() || null,
          agentOnline,
          agentResult,
        },
      });

      const emailDelivery = await sendLockCodeEmail({
        to: req.admin?.email,
        employeeId,
        code,
        reason: trimmedReason,
      });

      return res.json({
        success: true,
        status: "locked",
        lockCodeId: lockCode._id,
        code,
        agentOnline,
        emailSent: !emailDelivery?.skipped,
        message: emailDelivery?.skipped
          ? "Screen locked. Unlock code generated for admin use."
          : "Screen locked. Unlock code emailed to the admin account.",
      });
    }

    if (action === "unlock") {
      await LockCode.updateMany(
        { employeeId: employee._id, isUsed: false },
        {
          $set: {
            isUsed: true,
            usedAt: new Date(),
            unlockedBy: "admin",
          },
        },
      );

      let agentOnline = true;
      try {
        await sendAgentCommand(employeeId, "/action/unlock", {
          unlockedBy: "admin",
          adminId: req.admin._id.toString(),
        });
      } catch (err) {
        agentOnline = false;
        if (!isAgentUnavailableError(err)) throw err;
      }

      await syncEmployeeSessionState("/api/internal/session/unlock", {
        employeeId,
      });

      await auditService.log({
        type: "employee_unlocked",
        action: "employee_unlocked",
        actorId: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
        actorRole: req.admin?.role,
        resourceType: "employee",
        resourceId: employeeId,
        payload: {
          unlockedBy: "admin",
          workspaceId: employee.workspaceId?.toString?.() || null,
          agentOnline,
        },
      });

      return res.json({
        success: true,
        status: "unlocked",
        agentOnline,
        message: "Screen unlock command sent to employee.",
      });
    }

    if (action === "shutdown") {
      if (trimmedReason.length < 5) {
        return res.status(400).json({
          success: false,
          error: "Shutdown reason is required",
        });
      }

      let agentResponse = { agentOffline: true };
      try {
        const response = await sendAgentCommand(employeeId, "/action/shutdown", {
          reason: trimmedReason,
          delaySeconds: 30,
          adminId: req.admin._id.toString(),
          initiatedBy: req.admin?.email,
        });
        agentResponse = response.data || agentResponse;
      } catch (err) {
        if (!isAgentUnavailableError(err)) throw err;
      }

      await auditService.log({
        type: "employee_shutdown",
        action: "employee_shutdown",
        actorId: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
        actorRole: req.admin?.role,
        resourceType: "employee",
        resourceId: employeeId,
        reason: trimmedReason,
        payload: {
          workspaceId: employee.workspaceId?.toString?.() || null,
          agentOnline: !agentResponse.agentOffline,
          agentResponse,
        },
      });

      return res.json({
        success: true,
        status: "shutdown_initiated",
        message: "Shutdown command sent. PC will power off in 30 seconds.",
        agentOnline: !agentResponse.agentOffline,
      });
    }

    if (action === "alert") {
      const alertMessage = String(message || "").trim();
      if (alertMessage.length < 3) {
        return res.status(400).json({
          success: false,
          error: "Alert message is required",
        });
      }

      let agentOnline = true;
      const normalizedSeverity =
        String(severity || "warning").toLowerCase() === "critical"
          ? "critical"
          : String(severity || "warning").toLowerCase() === "info"
            ? "info"
            : "warning";

      const db = mongoose.connection.db;
      const adminAlert = {
        _id: new mongoose.Types.ObjectId(),
        employeeId,
        workspaceId: employee.workspaceId || null,
        message: alertMessage,
        severity: normalizedSeverity,
        sentBy: req.admin?.email || "admin",
        sentAt: new Date(),
        read: false,
      };

      await new SystemAlert({
        alertId: `ADMIN-${Date.now()}`,
        severity: normalizedSeverity === "critical" ? "critical" : normalizedSeverity === "info" ? "low" : "medium",
        category: "admin-message",
        employeeId,
        workspaceId: employee.workspaceId,
        title: "Admin Alert",
        description: alertMessage,
        status: "new",
        adminAction: {
          actionType: "send_alert",
          triggeredBy: req.admin._id,
          timestamp: new Date(),
          details: { severity: normalizedSeverity },
        },
      }).save();

      await db.collection("adminAlerts").insertOne(adminAlert);

      try {
        await sendAgentCommand(employeeId, "/action/alert", {
          message: alertMessage,
          severity: normalizedSeverity,
          adminId: req.admin._id.toString(),
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        agentOnline = false;
        if (!isAgentUnavailableError(err)) throw err;
      }

      await auditService.log({
        type: "employee_alert_sent",
        action: "employee_alert_sent",
        actorId: req.admin?._id?.toString?.() || String(req.admin?._id || ""),
        actorRole: req.admin?.role,
        resourceType: "employee",
        resourceId: employeeId,
        reason: alertMessage,
        payload: {
          severity: normalizedSeverity,
          workspaceId: employee.workspaceId?.toString?.() || null,
          agentOnline,
          alertId: adminAlert._id.toString(),
        },
      });

      return res.json({
        success: true,
        status: "alert_sent",
        message: "Alert delivered to employee screen.",
        agentOnline,
        alertId: adminAlert._id.toString(),
      });
    }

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
    console.error("[AdminActions] action trigger failed:", error.message);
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
