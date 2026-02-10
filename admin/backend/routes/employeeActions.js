import express from "express";
import mongoose from "mongoose";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import ConfigService from "../services/ConfigService.js";
import AuditService from "../services/AuditService.js";

const router = express.Router();
import {
  lockEmployee,
  terminateEmployee
} from "../services/employeeActions.js";

const configService = new ConfigService();
const auditService = new AuditService();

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
// Admin sends alert to specific employee
router.post(
  "/send-alert/:employeeId",
  adminAuthMiddleware,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { message, severity = "medium" } = req.body;
      const adminId = req.admin._id;

      // Create system alert record
      const alert = new SystemAlert({
        alertId: `ADMIN-${Date.now()}`,
        severity,
        category: "admin-notification",
        employeeId,
        title: "Admin Alert",
        description: message,
        status: "new",
        adminAction: {
          actionType: "send-alert",
          triggeredBy: adminId,
          timestamp: new Date(),
        },
      });

      await alert.save();

      // TODO: Send real-time notification to employee system
      // This would connect to your employee app via WebSocket/API

      res.json({
        success: true,
        message: "Alert sent to employee successfully",
        alertId: alert.alertId,
      });
    } catch (error) {
      console.error("Send alert error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to send alert",
      });
    }
  }
);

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

    // Create shutdown record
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

    await auditService.log({
      action: "shutdown_device",
      actorId: adminId.toString(),
      actorRole: req.admin?.role,
      resourceType: "employee",
      resourceId: employeeId,
      reason,
    });

    // TODO: Send shutdown command to employee system
    // This would trigger immediate shutdown of employee PC

    res.json({
      success: true,
      message: "Shutdown command sent successfully",
      alertId: alert.alertId,
    });
    } catch (error) {
      console.error("Shutdown error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to send shutdown command",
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
