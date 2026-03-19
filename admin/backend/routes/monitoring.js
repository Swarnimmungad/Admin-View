import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import ThreatAnalytics from "../models/ThreatAnalytics.js";
import SystemAlert from "../models/SystemAlerts.js";
import ActivityEvent from "../models/ActivityEvent.js";
import {
  buildWorkspaceMatch,
  getAllowedEmployeeIds,
  toWorkspaceObjectIds,
} from "../services/workspaceQueries.js";

const router = express.Router();
router.use(adminAuthMiddleware, workspaceScope);

// LAZY INITIALIZATION - Don't create DataSync at import time
let dataSyncService = null;

const ensureEmployeeModels = () => {
  if (!dataSyncService?.employeeDB) return;
  if (
    dataSyncService.employeeModels.Employee &&
    dataSyncService.employeeModels.FullTrackingParameters &&
    dataSyncService.employeeModels.Session
  ) {
    return;
  }

  if (typeof dataSyncService.registerEmployeeModels === "function") {
    try {
      dataSyncService.registerEmployeeModels();
    } catch (_error) {
      // Fallback to already-registered connection models.
    }
  }

  const names = dataSyncService.employeeDB.modelNames();
  if (!dataSyncService.employeeModels.Employee && names.includes("Employee")) {
    dataSyncService.employeeModels.Employee =
      dataSyncService.employeeDB.model("Employee");
  }
  if (
    !dataSyncService.employeeModels.FullTrackingParameters &&
    names.includes("FullTrackingParameters")
  ) {
    dataSyncService.employeeModels.FullTrackingParameters =
      dataSyncService.employeeDB.model("FullTrackingParameters");
  }
  if (!dataSyncService.employeeModels.Session && names.includes("Session")) {
    dataSyncService.employeeModels.Session =
      dataSyncService.employeeDB.model("Session");
  }
};

// Get or create DataSync service
const getDataSyncService = async () => {
  if (!dataSyncService) {
    const { default: DataSyncService } = await import(
      "../services/DataSync.js"
    );
    dataSyncService = new DataSyncService();

    // Wait for it to be ready
    await new Promise((resolve) => {
      const checkReady = () => {
        if (
          dataSyncService.employeeModels.Employee &&
          dataSyncService.employeeModels.FullTrackingParameters &&
          dataSyncService.employeeModels.Session
        ) {
          resolve(true);
        } else {
          setTimeout(checkReady, 100);
        }
      };
      checkReady();
    });
  }
  ensureEmployeeModels();

  if (
    !dataSyncService.employeeModels.Employee ||
    !dataSyncService.employeeModels.FullTrackingParameters ||
    !dataSyncService.employeeModels.Session
  ) {
    throw new Error("Employee models are not ready");
  }
  return dataSyncService;
};

// Dashboard overview data - ENHANCED
router.get("/dashboard", adminAuthMiddleware, async (req, res) => {
  try {
    // Get DataSync service (lazy initialization)
    const syncService = await getDataSyncService();

    const Employee = syncService.employeeModels.Employee;
    const FullTrackingParameters =
      syncService.employeeModels.FullTrackingParameters;
    const Session = syncService.employeeModels.Session;
    const allowedWorkspaceFilter = buildWorkspaceMatch(req.allowedWorkspaceIds);

    // Get all active employees with enhanced data
    const employees = await Employee.find({ isActive: true, ...allowedWorkspaceFilter })
      .select("-password")
      .sort({ lastActivity: -1 })
      .limit(50);
    const allowedEmployeeIds = employees.map((employee) => employee.employeeId);
    // Get active sessions
    const activeSessions = await Session.find({
      employeeId: { $in: allowedEmployeeIds },
      status: "active",
      lastHeartbeat: { $gte: new Date(Date.now() - 15 * 60 * 1000) }, // Last 15 minutes
    }).populate("employeeId", "name department");

    // Get recent tracking data (last 24 hours)
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentActivity = await FullTrackingParameters.find({
      employeeId: { $in: allowedEmployeeIds },
      timestamp: { $gte: yesterday },
    })
      .select(
        "employeeId timestamp itsScore sessionId keystrokeDynamics mouseMovement"
      )
      .sort({ timestamp: -1 })
      .limit(100);
    // Get system alerts with priority filtering
    const alerts = await SystemAlert.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      detectedAt: { $gte: yesterday },
    })
      .sort({ detectedAt: -1 })
      .limit(50);
    // Get threat analytics with enhanced metrics
    const analytics = await ThreatAnalytics.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      processedAt: { $gte: yesterday },
    })
      .sort({ processedAt: -1 })
      .limit(20);

    const recentVisionEvents = await ActivityEvent.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      timestamp: { $gte: yesterday },
    })
      .sort({ timestamp: -1 })
      .limit(50);
    // Calculate enhanced summary statistics
    const stats = {
      totalEmployees: employees.length,
      activeEmployees: employees.filter((emp) => emp.status === "active")
        .length,
      onlineEmployees: employees.filter((emp) => emp.status === "active")
        .length,
      highRiskEmployees: employees.filter(
        (emp) => (emp.itsScore?.current || 0) >= 0.7
      ).length,
      criticalRiskEmployees: employees.filter(
        (emp) => (emp.itsScore?.current || 0) >= 0.9
      ).length,
      totalAlerts: alerts.length,
      criticalAlerts: alerts.filter((alert) => alert.severity === "critical")
        .length,
      highAlerts: alerts.filter((alert) => alert.severity === "high").length,
      newAlerts: alerts.filter((alert) => alert.status === "new").length,
      activeSessions: activeSessions.length,
      averageITSScore:
        employees.length > 0
          ? employees.reduce(
              (sum, emp) => sum + (emp.itsScore?.current || 0),
              0
            ) / employees.length
          : 0,
      systemUptime: Math.floor(process.uptime() / 3600), // hours
      dataPointsToday: recentActivity.length,
    };

    // Calculate departmental statistics
    const departmentStats = employees.reduce((acc, emp) => {
      const dept = emp.department || "Unknown";
      if (!acc[dept]) {
        acc[dept] = {
          total: 0,
          active: 0,
          highRisk: 0,
          avgScore: 0,
          employees: [],
        };
      }
      acc[dept].total++;
      if (emp.status === "active") acc[dept].active++;
      if ((emp.itsScore?.current || 0) >= 0.7) acc[dept].highRisk++;
      acc[dept].avgScore += emp.itsScore?.current || 0;
      acc[dept].employees.push(emp.employeeId);
      return acc;
    }, {});

    // Calculate average scores for departments
    Object.keys(departmentStats).forEach((dept) => {
      departmentStats[dept].avgScore =
        departmentStats[dept].avgScore / departmentStats[dept].total;
    });
    res.json({
      success: true,
      data: {
        employees: employees.map((emp) => ({
          employeeId: emp.employeeId,
          name: emp.name,
          department: emp.department,
          position: emp.position,
          status: emp.status,
          itsScore: emp.itsScore,
          lastActivity: emp.lastActivity,
          riskLevel: emp.riskLevel,
          statistics: emp.statistics,
          monitoringSettings: emp.monitoringSettings,
        })),
        activeSessions: activeSessions.map((session) => ({
          sessionId: session.sessionId,
          employeeId: session.employeeId,
          startTime: session.startTime,
          lastHeartbeat: session.lastHeartbeat,
          duration: Math.floor((new Date() - session.startTime) / (1000 * 60)), // minutes
          stats: session.stats,
          deviceInfo: session.deviceInfo,
          location: session.location,
        })),
        recentActivity: recentActivity.map((activity) => ({
          _id: activity._id,
          employeeId: activity.employeeId,
          timestamp: activity.timestamp,
          itsScore: activity.itsScore?.value || 0,
          riskLevel: activity.itsScore?.riskLevel || "low",
          sessionId: activity.sessionId,
          hasKeystrokeData: !!activity.keystrokeDynamics,
          hasMouseData: !!activity.mouseMovement,
          confidence: activity.itsScore?.confidence || 0,
        })),
        alerts: alerts.map((alert) => ({
          _id: alert._id || alert.alertId,
          employeeId: alert.employeeId,
          employeeName: alert.employeeName,
          severity: alert.severity,
          category: alert.category,
          title: alert.title,
          description: alert.description,
          detectedAt: alert.detectedAt,
          status: alert.status,
          triggerData: alert.triggerData,
        })),
        analytics: analytics.map((analytic) => ({
          _id: analytic._id,
          employeeId: analytic.employeeId,
          analysisWindow: analytic.analysisWindow,
          threatMetrics: analytic.threatMetrics,
          processedAt: analytic.processedAt,
        })),
        visionEvents: recentVisionEvents,
        stats,
        departmentStats,
        systemInfo: {
          timestamp: new Date(),
          version: "1.0.0",
          environment: process.env.NODE_ENV || "development",
        },
      },
    });
  } catch (error) {
    console.error("❌ Dashboard fetch error:", error);
    if (String(error?.message || "").includes("models are not ready")) {
      return res.status(503).json({
        success: false,
        message: "Employee data sync is initializing. Please retry shortly.",
      });
    }
    res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard data",
      error: error.message,
    });
  }
});

// Recent activity events (vision analysis)
router.get("/activity", adminAuthMiddleware, async (req, res) => {
  try {
    const { limit = 100 } = req.query;
    const events = await ActivityEvent.find()
      .sort({ timestamp: -1 })
      .limit(parseInt(limit));

    res.json({ success: true, data: events });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch activity events",
      error: error.message,
    });
  }
});

// System health check - ENHANCED
router.get("/system-health", adminAuthMiddleware, async (req, res) => {
  try {
    const syncService = await getDataSyncService();

    const Employee = syncService.employeeModels.Employee;
    const FullTrackingParameters =
      syncService.employeeModels.FullTrackingParameters;
    const Session = syncService.employeeModels.Session;
    const allowedWorkspaceFilter = buildWorkspaceMatch(req.allowedWorkspaceIds);
    const allowedEmployeeIds = await getAllowedEmployeeIds(
      Employee,
      req.allowedWorkspaceIds,
      { isActive: true },
    );

    // Check database connections and counts
    const [
      employeeCount,
      activeEmployeeCount,
      trackingCount,
      sessionCount,
      activeSessionCount,
      alertCount,
      analyticsCount,
      newAlertsCount,
    ] = await Promise.all([
      Employee.countDocuments(allowedWorkspaceFilter),
      Employee.countDocuments({ isActive: true, ...allowedWorkspaceFilter }),
      FullTrackingParameters.countDocuments({ employeeId: { $in: allowedEmployeeIds } }),
      Session.countDocuments({ employeeId: { $in: allowedEmployeeIds } }),
      Session.countDocuments({ status: "active", employeeId: { $in: allowedEmployeeIds } }),
      SystemAlert.countDocuments({ workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) } }),
      ThreatAnalytics.countDocuments({ workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) } }),
      SystemAlert.countDocuments({
        status: "new",
        workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      }),
    ]);

    // Get latest sync time
    const latestAnalytics = await ThreatAnalytics.findOne({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
    }).sort({
      processedAt: -1,
    });

    // Get latest tracking data
    const latestTracking = await FullTrackingParameters.findOne({
      employeeId: { $in: allowedEmployeeIds },
    }).sort({
      timestamp: -1,
    });

    // Calculate system performance metrics
    const systemMetrics = {
      memory: process.memoryUsage(),
      uptime: process.uptime(),
      cpuUsage: process.cpuUsage(),
      version: process.version,
      platform: process.platform,
    };

    // Database connection health
    const dbHealth = {
      employeeDB: syncService.employeeModels.Employee
        ? "connected"
        : "disconnected",
      mainDB: "connected", // Since we're able to query
      connectionCount: Object.keys(syncService.employeeModels).length,
    };

    const health = {
      status: "healthy",
      timestamp: new Date(),
      databases: {
        employees: {
          total: employeeCount,
          active: activeEmployeeCount,
        },
        tracking: trackingCount,
        sessions: {
          total: sessionCount,
          active: activeSessionCount,
        },
        alerts: {
          total: alertCount,
          new: newAlertsCount,
        },
        analytics: analyticsCount,
      },
      sync: {
        lastAnalyticsSync: latestAnalytics?.processedAt || null,
        lastTrackingData: latestTracking?.timestamp || null,
        status: latestTracking ? "active" : "inactive",
      },
      dataSync: {
        status: dbHealth.employeeDB,
        models: Object.keys(syncService.employeeModels).length,
        connectionHealth: dbHealth,
      },
      system: systemMetrics,
      performance: {
        memoryUsageMB: Math.round(systemMetrics.memory.heapUsed / 1024 / 1024),
        uptimeHours: Math.round(systemMetrics.uptime / 3600),
        dataProcessingRate:
          trackingCount > 0
            ? Math.round(trackingCount / (systemMetrics.uptime / 3600))
            : 0, // per hour
      },
    };
    res.json({
      success: true,
      data: health,
    });
  } catch (error) {
    console.error("❌ System health check failed:", error);

    res.status(500).json({
      success: false,
      data: {
        status: "unhealthy",
        timestamp: new Date(),
        error: error.message,
        details: "System health check failed - check database connections",
      },
    });
  }
});

// Get active sessions - ENHANCED
router.get("/active-sessions", adminAuthMiddleware, async (req, res) => {
  try {
    const syncService = await getDataSyncService();

    const Employee = syncService.employeeModels.Employee;
    const FullTrackingParameters =
      syncService.employeeModels.FullTrackingParameters;
    const Session = syncService.employeeModels.Session;
    const allowedEmployeeIds = await getAllowedEmployeeIds(
      Employee,
      req.allowedWorkspaceIds,
    );

    // Get sessions with recent activity (configurable threshold)
    const { threshold = 15 } = req.query; // minutes
    const thresholdTime = new Date(Date.now() - threshold * 60 * 1000);

    // Method 1: Get from Session collection if available
    const sessionsFromDB = await Session.find({
      employeeId: { $in: allowedEmployeeIds },
      status: "active",
      lastHeartbeat: { $gte: thresholdTime },
    }).populate("employeeId", "name department position");

    // Method 2: Aggregate from tracking data for backup
    const sessionsFromTracking = await FullTrackingParameters.aggregate([
      {
        $match: {
          employeeId: { $in: allowedEmployeeIds },
          timestamp: { $gte: thresholdTime },
        },
      },
      {
        $group: {
          _id: {
            employeeId: "$employeeId",
            sessionId: "$sessionId",
          },
          lastActivity: { $max: "$timestamp" },
          firstActivity: { $min: "$timestamp" },
          currentITSScore: { $last: "$itsScore.value" },
          averageITSScore: { $avg: "$itsScore.value" },
          activityCount: { $sum: 1 },
          riskLevel: { $last: "$itsScore.riskLevel" },
          highRiskEvents: {
            $sum: {
              $cond: [{ $gte: ["$itsScore.value", 0.7] }, 1, 0],
            },
          },
        },
      },
      {
        $lookup: {
          from: "employees",
          localField: "_id.employeeId",
          foreignField: "employeeId",
          as: "employee",
        },
      },
      {
        $unwind: "$employee",
      },
      {
        $project: {
          employeeId: "$_id.employeeId",
          sessionId: "$_id.sessionId",
          employeeName: "$employee.name",
          department: "$employee.department",
          position: "$employee.position",
          lastHeartbeat: "$lastActivity",
          sessionStart: "$firstActivity",
          duration: {
            $divide: [
              { $subtract: ["$lastActivity", "$firstActivity"] },
              1000 * 60, // Convert to minutes
            ],
          },
          currentITSScore: { $ifNull: ["$currentITSScore", 0] },
          averageITSScore: { $ifNull: ["$averageITSScore", 0] },
          riskLevel: { $ifNull: ["$riskLevel", "low"] },
          activityCount: "$activityCount",
          highRiskEvents: "$highRiskEvents",
          status: "active",
          lastSeen: {
            $divide: [
              { $subtract: [new Date(), "$lastActivity"] },
              1000 * 60, // Minutes ago
            ],
          },
        },
      },
      {
        $sort: { lastHeartbeat: -1 },
      },
    ]);

    // Combine and deduplicate sessions
    const allSessions = [
      ...sessionsFromDB.map((session) => ({
        sessionId: session.sessionId,
        employeeId: session.employeeId,
        employeeName: session.employee?.name || "Unknown",
        department: session.employee?.department || "Unknown",
        position: session.employee?.position || "Unknown",
        lastHeartbeat: session.lastHeartbeat,
        sessionStart: session.startTime,
        duration: Math.floor((new Date() - session.startTime) / (1000 * 60)),
        currentITSScore: session.stats?.averageITSScore || 0,
        averageITSScore: session.stats?.averageITSScore || 0,
        riskLevel: "low", // Calculate based on score
        activityCount: session.stats?.dataPointsCollected || 0,
        highRiskEvents: session.stats?.alertsGenerated || 0,
        status: session.status,
        lastSeen: Math.floor(
          (new Date() - session.lastHeartbeat) / (1000 * 60)
        ),
        source: "session_db",
      })),
      ...sessionsFromTracking.map((session) => ({
        ...session,
        source: "tracking_data",
      })),
    ];

    // Remove duplicates (prefer session DB data)
    const uniqueSessions = allSessions.reduce((acc, session) => {
      const key = `${session.employeeId}-${session.sessionId}`;
      if (!acc[key] || session.source === "session_db") {
        acc[key] = session;
      }
      return acc;
    }, {});

    const activeSessions = Object.values(uniqueSessions);

    // Calculate session statistics
    const sessionStats = {
      totalActive: activeSessions.length,
      highRiskSessions: activeSessions.filter((s) => s.currentITSScore >= 0.7)
        .length,
      averageSessionDuration:
        activeSessions.length > 0
          ? activeSessions.reduce((sum, s) => sum + s.duration, 0) /
            activeSessions.length
          : 0,
      departmentDistribution: activeSessions.reduce((acc, session) => {
        acc[session.department] = (acc[session.department] || 0) + 1;
        return acc;
      }, {}),
      averageITSScore:
        activeSessions.length > 0
          ? activeSessions.reduce((sum, s) => sum + s.currentITSScore, 0) /
            activeSessions.length
          : 0,
    };
    res.json({
      success: true,
      data: {
        activeSessions,
        statistics: sessionStats,
        threshold: `${threshold} minutes`,
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error("❌ Active sessions fetch error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch active sessions",
      error: error.message,
    });
  }
});

// Get high-risk employees - ENHANCED
router.get("/high-risk", adminAuthMiddleware, async (req, res) => {
  try {
    const { threshold = 0.7, limit = 20, includeInactive = false } = req.query;
    const syncService = await getDataSyncService();
    const Employee = syncService.employeeModels.Employee;
    const FullTrackingParameters =
      syncService.employeeModels.FullTrackingParameters;
    const filters = {
      "itsScore.current": { $gte: parseFloat(threshold) },
      ...buildWorkspaceMatch(req.allowedWorkspaceIds),
    };

    // Build query filters
    if (!includeInactive) {
      filters.isActive = true;
    }

    // Get employees with high ITS scores
    const highRiskEmployees = await Employee.find(filters)
      .select("-password")
      .sort({ "itsScore.current": -1 })
      .limit(parseInt(limit));

    // Get recent activity for each high-risk employee
    const employeesWithActivity = await Promise.all(
      highRiskEmployees.map(async (emp) => {
        const recentActivity = await FullTrackingParameters.findOne({
          employeeId: emp.employeeId,
        }).sort({ timestamp: -1 });

        const last24Hours = await FullTrackingParameters.countDocuments({
          employeeId: emp.employeeId,
          timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        });

        const highRiskEvents = await FullTrackingParameters.countDocuments({
          employeeId: emp.employeeId,
          "itsScore.value": { $gte: 0.7 },
          timestamp: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }, // Last week
        });

        return {
          employeeId: emp.employeeId,
          name: emp.name,
          department: emp.department,
          position: emp.position,
          itsScore: emp.itsScore,
          riskLevel: emp.riskLevel,
          lastActivity: emp.lastActivity,
          status: emp.status,
          recentDataPoints: last24Hours,
          highRiskEventsWeek: highRiskEvents,
          latestActivity: recentActivity?.timestamp || null,
          trendAnalysis: {
            score: emp.itsScore?.current || 0,
            trend:
              emp.itsScore?.current > emp.itsScore?.average
                ? "increasing"
                : "stable",
            confidence: recentActivity?.itsScore?.confidence || 0,
          },
        };
      })
    );

    // Calculate risk analytics
    const riskAnalytics = {
      totalHighRisk: employeesWithActivity.length,
      criticalRisk: employeesWithActivity.filter(
        (emp) => emp.itsScore?.current >= 0.9
      ).length,
      averageRiskScore:
        employeesWithActivity.length > 0
          ? employeesWithActivity.reduce(
              (sum, emp) => sum + (emp.itsScore?.current || 0),
              0
            ) / employeesWithActivity.length
          : 0,
      departmentBreakdown: employeesWithActivity.reduce((acc, emp) => {
        acc[emp.department] = (acc[emp.department] || 0) + 1;
        return acc;
      }, {}),
      trendingUp: employeesWithActivity.filter(
        (emp) => emp.trendAnalysis.trend === "increasing"
      ).length,
    };
    res.json({
      success: true,
      data: {
        highRiskEmployees: employeesWithActivity,
        analytics: riskAnalytics,
        filters: {
          threshold: parseFloat(threshold),
          limit: parseInt(limit),
          includeInactive: includeInactive === "true",
        },
        timestamp: new Date(),
      },
    });
  } catch (error) {
    console.error("❌ High-risk employees fetch error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch high-risk employees",
      error: error.message,
    });
  }
});

// Real-time statistics endpoint - NEW
router.get("/realtime-stats", adminAuthMiddleware, async (req, res) => {
  try {
    const syncService = await getDataSyncService();

    const Employee = syncService.employeeModels.Employee;
    const FullTrackingParameters =
      syncService.employeeModels.FullTrackingParameters;
    const Session = syncService.employeeModels.Session;
    const allowedWorkspaceFilter = buildWorkspaceMatch(req.allowedWorkspaceIds);
    const allowedEmployeeIds = await getAllowedEmployeeIds(
      Employee,
      req.allowedWorkspaceIds,
    );

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Get real-time counts
    const [
      totalEmployees,
      activeEmployees,
      activeSessions,
      recentLogins,
      dataPointsLastHour,
      alertsLastHour,
      highRiskCount,
      avgITSScore,
    ] = await Promise.all([
      Employee.countDocuments({ isActive: true, ...allowedWorkspaceFilter }),
      Employee.countDocuments({ status: "active", ...allowedWorkspaceFilter }),
      Session.countDocuments({ status: "active", employeeId: { $in: allowedEmployeeIds } }),
      Session.countDocuments({ startTime: { $gte: oneHourAgo }, employeeId: { $in: allowedEmployeeIds } }),
      FullTrackingParameters.countDocuments({
        employeeId: { $in: allowedEmployeeIds },
        timestamp: { $gte: oneHourAgo },
      }),
      SystemAlert.countDocuments({
        detectedAt: { $gte: oneHourAgo },
        workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      }),
      Employee.countDocuments({
        "itsScore.current": { $gte: 0.7 },
        isActive: true,
        ...allowedWorkspaceFilter,
      }),
      Employee.aggregate([
        { $match: { isActive: true, ...allowedWorkspaceFilter } },
        { $group: { _id: null, avgScore: { $avg: "$itsScore.current" } } },
      ]),
    ]);

    const realTimeStats = {
      timestamp: now,
      employees: {
        total: totalEmployees,
        active: activeEmployees,
        highRisk: highRiskCount,
        riskPercentage:
          totalEmployees > 0
            ? ((highRiskCount / totalEmployees) * 100).toFixed(1)
            : 0,
      },
      sessions: {
        active: activeSessions,
        newLastHour: recentLogins,
      },
      activity: {
        dataPointsLastHour,
        alertsLastHour,
        averageITSScore: avgITSScore[0]?.avgScore || 0,
      },
      system: {
        uptime: process.uptime(),
        memoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        processingRate: Math.round(dataPointsLastHour / 60), // per minute
      },
    };

    res.json({
      success: true,
      data: realTimeStats,
    });
  } catch (error) {
    console.error("❌ Real-time stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch real-time statistics",
      error: error.message,
    });
  }
});

// Department analytics - NEW
router.get("/department-analytics", adminAuthMiddleware, async (req, res) => {
  try {
    const syncService = await getDataSyncService();
    const Employee = syncService.employeeModels.Employee;

    const departmentStats = await Employee.aggregate([
      { $match: { isActive: true, ...buildWorkspaceMatch(req.allowedWorkspaceIds) } },
      {
        $group: {
          _id: "$department",
          totalEmployees: { $sum: 1 },
          activeEmployees: {
            $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
          },
          highRiskEmployees: {
            $sum: { $cond: [{ $gte: ["$itsScore.current", 0.7] }, 1, 0] },
          },
          averageITSScore: { $avg: "$itsScore.current" },
          employees: { $push: "$employeeId" },
        },
      },
      {
        $project: {
          department: "$_id",
          totalEmployees: 1,
          activeEmployees: 1,
          highRiskEmployees: 1,
          averageITSScore: { $round: ["$averageITSScore", 3] },
          riskPercentage: {
            $round: [
              {
                $multiply: [
                  { $divide: ["$highRiskEmployees", "$totalEmployees"] },
                  100,
                ],
              },
              1,
            ],
          },
          employeeCount: { $size: "$employees" },
        },
      },
      { $sort: { highRiskEmployees: -1 } },
    ]);

    res.json({
      success: true,
      data: {
        departments: departmentStats,
        summary: {
          totalDepartments: departmentStats.length,
          highestRisk: departmentStats[0]?.department || "N/A",
          overallAverage:
            departmentStats.reduce(
              (sum, dept) => sum + dept.averageITSScore,
              0
            ) / departmentStats.length || 0,
        },
      },
    });
  } catch (error) {
    console.error("❌ Department analytics error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department analytics",
      error: error.message,
    });
  }
});

export default router;
