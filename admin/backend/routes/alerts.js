import express from "express";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import { toWorkspaceObjectIds } from "../services/workspaceQueries.js";

const router = express.Router();
router.use(adminAuthMiddleware, workspaceScope);

// Get all alerts with filtering
router.get("/", adminAuthMiddleware, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      severity,
      status,
      category,
      employeeId,
    } = req.query;

    // Build filter query
    const filter = {
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
    };
    if (severity) filter.severity = severity;
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (employeeId) filter.employeeId = employeeId;

    // Get alerts with pagination
    const alerts = await SystemAlert.find(filter)
      .sort({ detectedAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .populate("assignedTo", "username role")
      .populate("resolution.resolvedBy", "username");

    const total = await SystemAlert.countDocuments(filter);

    res.json({
      success: true,
      alerts, // ✅ FIXED: Return alerts directly (matching frontend expectation)
      data: {
        alerts,
        pagination: {
          current: parseInt(page),
          pages: Math.ceil(total / limit),
          total,
          limit: parseInt(limit),
        },
      },
    });
  } catch (error) {
    console.error("Get alerts error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch alerts" });
  }
});

// Get alert by ID
router.get("/:alertId", adminAuthMiddleware, async (req, res) => {
  try {
    const alert = await SystemAlert.findOne({
      alertId: req.params.alertId,
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
    })
      .populate("assignedTo", "username role email")
      .populate("resolution.resolvedBy", "username");

    if (!alert) {
      return res
        .status(404)
        .json({ success: false, message: "Alert not found" });
    }

    res.json({ success: true, data: alert });
  } catch (error) {
    console.error("Get alert error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch alert" });
  }
});

// ✅ NEW: ACKNOWLEDGE SINGLE ALERT
router.patch("/:alertId/acknowledge", adminAuthMiddleware, async (req, res) => {
  try {
    const { alertId } = req.params;
    // Find by both _id and alertId to handle different formats
    const alert = await SystemAlert.findOne({
      $or: [{ _id: alertId }, { alertId: alertId }],
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
    });

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: "Alert not found",
      });
    }

    // Update the alert
    const updatedAlert = await SystemAlert.findByIdAndUpdate(
      alert._id,
      {
        status: "acknowledged",
        acknowledged: true,
        acknowledgedBy: req.admin.id || req.admin._id,
        acknowledgedAt: new Date(),
        updatedAt: new Date(),
      },
      { new: true }
    );
    res.json({
      success: true,
      message: "Alert acknowledged successfully",
      alert: updatedAlert,
    });
  } catch (error) {
    console.error("❌ Acknowledge alert error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to acknowledge alert",
      error: error.message,
    });
  }
});

// ✅ NEW: BULK ACKNOWLEDGE ALERTS
router.post("/bulk-acknowledge", adminAuthMiddleware, async (req, res) => {
  try {
    const { alertIds } = req.body;

    if (!alertIds || !Array.isArray(alertIds)) {
      return res.status(400).json({
        success: false,
        message: "alertIds array is required",
      });
    }
    // Handle both _id and alertId formats
    const alerts = await SystemAlert.find({
      $or: [{ _id: { $in: alertIds } }, { alertId: { $in: alertIds } }],
    });

    const foundIds = alerts.map((alert) => alert._id);

    const result = await SystemAlert.updateMany(
      { _id: { $in: foundIds } },
      {
        status: "acknowledged",
        acknowledged: true,
        acknowledgedBy: req.admin.id || req.admin._id,
        acknowledgedAt: new Date(),
        updatedAt: new Date(),
      }
    );
    res.json({
      success: true,
      message: `${result.modifiedCount} alerts acknowledged successfully`,
      acknowledgedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("❌ Bulk acknowledge error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to acknowledge alerts",
      error: error.message,
    });
  }
});

// ✅ NEW: ACKNOWLEDGE ALL PENDING ALERTS
router.post("/acknowledge-all", adminAuthMiddleware, async (req, res) => {
  try {
    const result = await SystemAlert.updateMany(
      {
        status: { $in: ["new", "pending"] },
        workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
        acknowledged: { $ne: true },
      },
      {
        status: "acknowledged",
        acknowledged: true,
        acknowledgedBy: req.admin.id || req.admin._id,
        acknowledgedAt: new Date(),
        updatedAt: new Date(),
      }
    );
    res.json({
      success: true,
      message: `All ${result.modifiedCount} pending alerts acknowledged successfully`,
      acknowledgedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("❌ Acknowledge all error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to acknowledge all alerts",
      error: error.message,
    });
  }
});

// Update alert status
router.patch("/:alertId/status", adminAuthMiddleware, async (req, res) => {
  try {
    const { status, notes } = req.body;
    const { alertId } = req.params;

    const validStatuses = [
      "new",
      "investigating",
      "resolved",
      "false-positive",
      "acknowledged", // ✅ ADDED acknowledged status
    ];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status. Must be one of: " + validStatuses.join(", "),
      });
    }

    const updateData = { status };

    if (notes) {
      updateData.$push = { investigationNotes: notes };
    }

    const alert = await SystemAlert.findOneAndUpdate({
      alertId,
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
    }, updateData, {
      new: true,
      runValidators: true,
    });

    if (!alert) {
      return res
        .status(404)
        .json({ success: false, message: "Alert not found" });
    }

    res.json({
      success: true,
      message: "Alert status updated successfully",
      data: alert,
    });
  } catch (error) {
    console.error("Update alert status error:", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to update alert status" });
  }
});

// Assign alert to admin user
router.patch("/:alertId/assign", adminAuthMiddleware, async (req, res) => {
  try {
    const { assignedTo } = req.body; // AdminUser ID
    const { alertId } = req.params;

    const alert = await SystemAlert.findOneAndUpdate(
      {
        alertId,
        workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      },
      {
        assignedTo,
        status: assignedTo ? "investigating" : "new",
      },
      { new: true }
    ).populate("assignedTo", "username");

    if (!alert) {
      return res
        .status(404)
        .json({ success: false, message: "Alert not found" });
    }

    res.json({
      success: true,
      message: "Alert assignment updated successfully",
      data: alert,
    });
  } catch (error) {
    console.error("Assign alert error:", error);
    res.status(500).json({ success: false, message: "Failed to assign alert" });
  }
});

// Resolve alert
router.patch("/:alertId/resolve", adminAuthMiddleware, async (req, res) => {
  try {
    const { action, outcome } = req.body;
    const { alertId } = req.params;

    const alert = await SystemAlert.findOneAndUpdate(
      {
        alertId,
        workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      },
      {
        status: "resolved",
        "resolution.action": action,
        "resolution.outcome": outcome,
        "resolution.resolvedAt": new Date(),
        "resolution.resolvedBy": req.admin._id,
      },
      { new: true }
    ).populate("resolution.resolvedBy", "username");

    if (!alert) {
      return res
        .status(404)
        .json({ success: false, message: "Alert not found" });
    }

    res.json({
      success: true,
      message: "Alert resolved successfully",
      data: alert,
    });
  } catch (error) {
    console.error("Resolve alert error:", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to resolve alert" });
  }
});

// Get alert statistics
router.get("/stats/overview", adminAuthMiddleware, async (req, res) => {
  try {
    const { timeRange = "7d" } = req.query;

    // Calculate date range
    let startDate;
    switch (timeRange) {
      case "24h":
        startDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
        break;
      case "7d":
        startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    }

    // Get alert statistics
    const stats = await SystemAlert.aggregate([
      {
        $match: {
          workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
          detectedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: null,
          totalAlerts: { $sum: 1 },
          newAlerts: { $sum: { $cond: [{ $eq: ["$status", "new"] }, 1, 0] } },
          investigating: {
            $sum: { $cond: [{ $eq: ["$status", "investigating"] }, 1, 0] },
          },
          resolved: {
            $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] },
          },
          acknowledged: {
            // ✅ ADDED acknowledged stats
            $sum: { $cond: [{ $eq: ["$status", "acknowledged"] }, 1, 0] },
          },
          falsePositives: {
            $sum: { $cond: [{ $eq: ["$status", "false-positive"] }, 1, 0] },
          },
          critical: {
            $sum: { $cond: [{ $eq: ["$severity", "critical"] }, 1, 0] },
          },
          high: { $sum: { $cond: [{ $eq: ["$severity", "high"] }, 1, 0] } },
          medium: { $sum: { $cond: [{ $eq: ["$severity", "medium"] }, 1, 0] } },
          low: { $sum: { $cond: [{ $eq: ["$severity", "low"] }, 1, 0] } },
        },
      },
    ]);

    // Get top alert categories
    const topCategories = await SystemAlert.aggregate([
      {
        $match: {
          workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
          detectedAt: { $gte: startDate },
        },
      },
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
        },
      },
      {
        $sort: { count: -1 },
      },
      {
        $limit: 5,
      },
    ]);

    const result = stats[0] || {};

    res.json({
      success: true,
      data: {
        timeRange,
        overview: {
          totalAlerts: result.totalAlerts || 0,
          pendingAlerts: (result.newAlerts || 0) + (result.investigating || 0),
          resolvedAlerts: result.resolved || 0,
          acknowledgedAlerts: result.acknowledged || 0, // ✅ ADDED
          falsePositives: result.falsePositives || 0,
        },
        bySeverity: {
          critical: result.critical || 0,
          high: result.high || 0,
          medium: result.medium || 0,
          low: result.low || 0,
        },
        byStatus: {
          new: result.newAlerts || 0,
          investigating: result.investigating || 0,
          resolved: result.resolved || 0,
          acknowledged: result.acknowledged || 0, // ✅ ADDED
          falsePositive: result.falsePositives || 0,
        },
        topCategories,
      },
    });
  } catch (error) {
    console.error("Alert stats error:", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch alert statistics" });
  }
});

export default router;
