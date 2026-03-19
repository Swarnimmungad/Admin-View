import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import DataSyncService from "../services/DataSync.js";
import ThreatAnalytics from "../models/ThreatAnalytics.js";
import {
  buildWorkspaceMatch,
  ensureEmployeeWorkspaceAccess,
  toWorkspaceObjectIds,
} from "../services/workspaceQueries.js";

const router = express.Router();
const dataSyncService = new DataSyncService();
router.use(adminAuthMiddleware, workspaceScope);

const resolveEmployeeModels = () => {
  let Employee = dataSyncService.employeeModels.Employee;
  let FullTrackingParameters =
    dataSyncService.employeeModels.FullTrackingParameters;

  // Fallback for hot-reload timing where map is empty but connection is alive.
  if ((!Employee || !FullTrackingParameters) && dataSyncService.employeeDB) {
    try {
      if (typeof dataSyncService.registerEmployeeModels === "function") {
        dataSyncService.registerEmployeeModels();
      }
      const names = dataSyncService.employeeDB.modelNames();
      if (!Employee && names.includes("Employee")) {
        Employee = dataSyncService.employeeDB.model("Employee");
      }
      if (!FullTrackingParameters && names.includes("FullTrackingParameters")) {
        FullTrackingParameters =
          dataSyncService.employeeDB.model("FullTrackingParameters");
      }
    } catch (_error) {
      // Ignore and let caller handle unavailable models with a 503.
    }
  }

  return { Employee, FullTrackingParameters };
};

// Wait for DataSync to be ready
const waitForDataSync = () => {
  return new Promise((resolve) => {
    const checkReady = () => {
      if (
        dataSyncService.employeeModels.FullTrackingParameters &&
        dataSyncService.employeeModels.Employee
      ) {
        resolve(true);
      } else {
        setTimeout(checkReady, 100);
      }
    };
    checkReady();
  });
};

// Analytics overview endpoint
// Update the overview route in routes/analytics.js
router.get("/overview", adminAuthMiddleware, async (req, res) => {
  try {
    const { timeRange = "daily" } = req.query;

    // Calculate date range
    const now = new Date();
    let startDate;

    switch (timeRange) {
      case "hourly":
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000); // Last 24 hours
        break;
      case "daily":
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); // Last 7 days
        break;
      case "weekly":
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000); // Last 30 days
        break;
      default:
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    }

    // Get analytics data
    const analyticsData = await ThreatAnalytics.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      analysisWindow: timeRange,
      windowStart: { $gte: startDate },
    }).sort({ windowStart: -1 });

    // ✅ Transform data for chart display
    const chartData = analyticsData.map((item) => ({
      time: new Date(item.windowStart).toLocaleDateString(),
      date: item.windowStart,
      threatScore: item.threatMetrics?.averageITSScore || 0,
      alerts: item.threatMetrics?.totalAlerts || 0,
      sessions: item.threatMetrics?.totalSessions || 0,
      riskLevel: item.threatMetrics?.averageITSScore
        ? item.threatMetrics.averageITSScore > 0.7
          ? "high"
          : item.threatMetrics.averageITSScore > 0.4
          ? "medium"
          : "low"
        : "low",
      processedAt: item.processedAt,
    }));

    // Get summary statistics
    const summary = {
      totalEmployeesAnalyzed: [
        ...new Set(analyticsData.map((a) => a.employeeId)),
      ].length,
      avgThreatScore:
        analyticsData.reduce(
          (sum, item) => sum + (item.threatMetrics?.averageITSScore || 0),
          0
        ) / analyticsData.length || 0,
      totalAlerts: analyticsData.reduce(
        (sum, item) => sum + (item.threatMetrics?.totalAlerts || 0),
        0
      ),
      totalSessions: analyticsData.reduce(
        (sum, item) => sum + (item.threatMetrics?.totalSessions || 0),
        0
      ),
      highRiskSessions: analyticsData.reduce(
        (sum, item) => sum + (item.threatMetrics?.highRiskSessions || 0),
        0
      ),
    };

    res.json({
      success: true,
      data: chartData, // ✅ Chart-ready data
      analytics: summary,
      timeRange,
      dataPoints: analyticsData.length,
    });
  } catch (error) {
    console.error("Analytics overview error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch analytics overview",
    });
  }
});

// Generate time series data for charts
function generateTimeSeries(trackingData, windowStart, windowEnd, timeRange) {
  const timeSeries = [];
  const intervalMs = getIntervalMs(timeRange);

  let currentTime = new Date(windowStart);
  while (currentTime <= windowEnd) {
    const nextTime = new Date(currentTime.getTime() + intervalMs);

    const dataInInterval = trackingData.filter(
      (d) => d.timestamp >= currentTime && d.timestamp < nextTime
    );

    const avgScore =
      dataInInterval.length > 0
        ? dataInInterval.reduce((sum, d) => sum + (d.itsScore?.value || 0), 0) /
          dataInInterval.length
        : 0;

    timeSeries.push({
      timestamp: currentTime.toISOString(),
      averageScore: Math.round(avgScore * 1000) / 1000,
      dataPointsCount: dataInInterval.length,
      highRiskCount: dataInInterval.filter(
        (d) => (d.itsScore?.value || 0) >= 0.7
      ).length,
    });

    currentTime = nextTime;
  }

  return timeSeries;
}

function getIntervalMs(timeRange) {
  switch (timeRange) {
    case "hourly":
      return 5 * 60 * 1000; // 5 minutes
    case "daily":
      return 60 * 60 * 1000; // 1 hour
    case "weekly":
      return 6 * 60 * 60 * 1000; // 6 hours
    case "monthly":
      return 24 * 60 * 60 * 1000; // 1 day
    default:
      return 60 * 60 * 1000; // 1 hour
  }
}

// Add this new route to routes/analytics.js
// Add these NEW routes to routes/analytics.js for Real ITS data

// Real ITS Chart Data endpoint
router.get("/chart-data", adminAuthMiddleware, async (req, res) => {
  try {
    const { timeRange = "daily", limit = 30 } = req.query;
    // Calculate date range
    const now = new Date();
    let startDate;

    switch (timeRange) {
      case "hourly":
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case "daily":
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "weekly":
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    }

    // Get REAL ThreatAnalytics data
    const analyticsData = await ThreatAnalytics.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      analysisWindow: timeRange,
      windowStart: { $gte: startDate },
    })
      .sort({ windowStart: 1 })
      .limit(parseInt(limit));

    // Transform for chart display with REAL ITS scores
    const chartData = analyticsData.map((item) => ({
      time: new Date(item.windowStart).toLocaleDateString(),
      date: item.windowStart,
      threatScore: item.threatMetrics?.averageITSScore || 0, // ✅ REAL ITS SCORE
      alerts: item.threatMetrics?.totalAlerts || 0,
      sessions: item.threatMetrics?.totalSessions || 0,
      dataSource: "real-analytics",
      employeeId: item.employeeId,
      processedAt: item.processedAt,
    }));
    res.json({
      success: true,
      data: chartData,
      summary: {
        totalDataPoints: chartData.length,
        avgThreatScore:
          chartData.reduce((sum, item) => sum + item.threatScore, 0) /
          chartData.length,
        totalAlerts: chartData.reduce((sum, item) => sum + item.alerts, 0),
        latestScore: chartData[chartData.length - 1]?.threatScore || 0,
        dataRange: {
          from: chartData[0]?.time,
          to: chartData[chartData.length - 1]?.time,
        },
      },
      timeRange,
      source: "real-its-analytics",
    });
  } catch (error) {
    console.error("Real ITS chart data error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch real ITS chart data",
      error: error.message,
    });
  }
});

// Department Risk with Real Data
// Add this NEW endpoint to routes/analytics.js
router.get("/department-risk", adminAuthMiddleware, async (req, res) => {
  try {
    await waitForDataSync();
    const { Employee, FullTrackingParameters } = resolveEmployeeModels();

    if (!Employee || !FullTrackingParameters) {
      return res.status(503).json({
        success: false,
        message: "Employee models are not ready yet",
      });
    }

    // Get all employees with their departments
    const employees = await Employee.find(buildWorkspaceMatch(req.allowedWorkspaceIds)).select(
      "name department email status"
    );
    const departments = {};

    // Process each employee
    for (const emp of employees) {
      const dept = emp.department || "IT Security";

      if (!departments[dept]) {
        departments[dept] = {
          name: dept,
          employees: 0,
          totalITSScore: 0,
          activeAlerts: 0,
          sessions: 0,
          highRiskEmployees: [],
        };
      }

      // Get latest ITS score for this employee
      const latestTracking = await FullTrackingParameters.findOne({
        employeeId: emp.employeeId,
        "itsScore.value": { $exists: true },
      }).sort({ timestamp: -1 });

      const itsScore = latestTracking?.itsScore?.value || 0;
      departments[dept].employees++;
      departments[dept].totalITSScore += itsScore;
      departments[dept].sessions++;

      // Count high-risk alerts (ITS score >= 0.7)
      if (itsScore >= 0.7) {
        departments[dept].activeAlerts++;
        departments[dept].highRiskEmployees.push({
          name: emp.name,
          score: itsScore,
        });
      }
    }

    // Transform to frontend format
    const departmentList = Object.values(departments).map((dept) => {
      const avgScore =
        dept.employees > 0 ? dept.totalITSScore / dept.employees : 0;

      return {
        name: dept.name,
        employees: dept.employees,
        avgThreatScore: avgScore,
        riskLevel:
          avgScore >= 0.7
            ? "critical"
            : avgScore >= 0.06
            ? "high"
            : avgScore >= 0.03
            ? "medium"
            : "low",
        activeAlerts: dept.activeAlerts,
        trend: avgScore >= 0.05 ? "up" : avgScore <= 0.02 ? "down" : "stable",
        sessions: dept.sessions,
        highRiskEmployees: dept.highRiskEmployees,
      };
    });
    res.json({
      success: true,
      departments: departmentList,
      source: "real-database-data",
      totalEmployees: employees.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Department risk data error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch department risk data",
      error: error.message,
    });
  }
});

// Employee-specific analytics
router.get("/employee/:employeeId", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { timeRange = "daily" } = req.query;

    await waitForDataSync();

    const FullTrackingParameters =
      dataSyncService.employeeModels.FullTrackingParameters;
    const Employee = dataSyncService.employeeModels.Employee;
    const employee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const trackingData = await FullTrackingParameters.find({
      employeeId,
      timestamp: { $gte: new Date(Date.now() - getTimeRangeMs(timeRange)) },
    }).sort({ timestamp: 1 });

    const analytics = {
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        department: employee.department,
        currentScore: employee.itsScore?.current || 0,
      },
      metrics: {
        totalDataPoints: trackingData.length,
        averageScore:
          trackingData.length > 0
            ? trackingData.reduce(
                (sum, d) => sum + (d.itsScore?.value || 0),
                0
              ) / trackingData.length
            : 0,
        highestScore:
          trackingData.length > 0
            ? Math.max(...trackingData.map((d) => d.itsScore?.value || 0))
            : 0,
        riskEvents: trackingData.filter((d) => (d.itsScore?.value || 0) >= 0.7)
          .length,
      },
      timeSeries: trackingData.map((d) => ({
        timestamp: d.timestamp,
        itsScore: d.itsScore?.value || 0,
        riskLevel: d.itsScore?.riskLevel || "low",
      })),
    };

    res.json({
      success: true,
      analytics,
    });
  } catch (error) {
    console.error("❌ Employee analytics error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get employee analytics",
    });
  }
});

function getTimeRangeMs(timeRange) {
  switch (timeRange) {
    case "hourly":
      return 60 * 60 * 1000;
    case "daily":
      return 24 * 60 * 60 * 1000;
    case "weekly":
      return 7 * 24 * 60 * 60 * 1000;
    case "monthly":
      return 30 * 24 * 60 * 60 * 1000;
    default:
      return 24 * 60 * 60 * 1000;
  }
}

export default router;
