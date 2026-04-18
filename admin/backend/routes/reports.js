import express from "express";
import ThreatAnalytics from "../models/ThreatAnalytics.js";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import { logger } from "../utils/logger.js";
import GeneratedReport from "../models/GeneratedReport.js";
import { generateForensicReport } from "../services/forensicReportService.js";
import { toWorkspaceObjectIds } from "../services/workspaceQueries.js";

const router = express.Router();
router.use(adminAuthMiddleware, workspaceScope);

const safeAnalyzeRiskFactors = (analytics) => {
  if (typeof analyzeRiskFactors !== "function") {
    logger.warn("reports_analyze_risk_factors_unavailable");
    return {
      riskFactors: [],
      analysis: null,
      message: "Risk analysis service temporarily unavailable",
    };
  }

  try {
    return {
      riskFactors: analyzeRiskFactors(analytics),
      analysis: null,
      message: null,
    };
  } catch (error) {
    logger.warn("reports_analyze_risk_factors_failed", {
      error: error.message,
    });
    return {
      riskFactors: [],
      analysis: null,
      message: "Risk analysis service temporarily unavailable",
    };
  }
};

// Generate threat summary report
router.get("/threat-summary", adminAuthMiddleware, async (req, res) => {
  try {
    const { startDate, endDate, format = "json" } = req.query;

    const start = startDate
      ? new Date(startDate)
      : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const end = endDate ? new Date(endDate) : new Date();

    // Get analytics data for the period
    const analyticsData = await ThreatAnalytics.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      windowStart: { $gte: start },
      windowEnd: { $lte: end },
    }).sort({ windowStart: -1 });

    // Get alerts for the period
    const alertsData = await SystemAlert.find({
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      detectedAt: { $gte: start, $lte: end },
    }).sort({ detectedAt: -1 });

    // Generate summary statistics
    const summary = {
      reportPeriod: {
        startDate: start,
        endDate: end,
        durationDays: Math.ceil((end - start) / (24 * 60 * 60 * 1000)),
      },
      employeesAnalyzed: [...new Set(analyticsData.map((a) => a.employeeId))]
        .length,
      totalDataPoints: analyticsData.length,
      threatMetrics: {
        averageITSScore:
          analyticsData.length > 0
            ? analyticsData.reduce(
                (sum, a) => sum + a.threatMetrics.averageITSScore,
                0
              ) / analyticsData.length
            : 0,
        highestITSScore:
          analyticsData.length > 0
            ? Math.max(
                ...analyticsData.map((a) => a.threatMetrics.averageITSScore)
              )
            : 0,
        totalAlerts: alertsData.length,
        criticalAlerts: alertsData.filter((a) => a.severity === "critical")
          .length,
        highRiskSessions: analyticsData.reduce(
          (sum, a) => sum + a.threatMetrics.highRiskSessions,
          0
        ),
      },
    };

    // Top risk employees
    const employeeRiskMap = new Map();
    analyticsData.forEach((a) => {
      const current = employeeRiskMap.get(a.employeeId) || {
        totalScore: 0,
        count: 0,
        alerts: 0,
      };
      employeeRiskMap.set(a.employeeId, {
        totalScore: current.totalScore + a.threatMetrics.averageITSScore,
        count: current.count + 1,
        alerts: current.alerts + a.threatMetrics.totalAlerts,
      });
    });

    const topRiskEmployees = Array.from(employeeRiskMap.entries())
      .map(([employeeId, data]) => ({
        employeeId,
        averageITSScore: data.totalScore / data.count,
        totalAlerts: data.alerts,
        analysisPeriods: data.count,
      }))
      .sort((a, b) => b.averageITSScore - a.averageITSScore)
      .slice(0, 10);

    // Alert breakdown
    const alertBreakdown = {
      bySeverity: alertsData.reduce((acc, alert) => {
        acc[alert.severity] = (acc[alert.severity] || 0) + 1;
        return acc;
      }, {}),
      byCategory: alertsData.reduce((acc, alert) => {
        acc[alert.category] = (acc[alert.category] || 0) + 1;
        return acc;
      }, {}),
      byStatus: alertsData.reduce((acc, alert) => {
        acc[alert.status] = (acc[alert.status] || 0) + 1;
        return acc;
      }, {}),
    };

    const report = {
      success: true,
      reportType: "threat-summary",
      generatedAt: new Date(),
      summary,
      topRiskEmployees,
      alertBreakdown,
      recentCriticalAlerts: alertsData
        .filter((a) => a.severity === "critical")
        .slice(0, 5),
    };

    if (format === "csv") {
      // Convert to CSV format
      let csv = "Employee ID,Average ITS Score,Total Alerts,Analysis Periods\n";
      topRiskEmployees.forEach((emp) => {
        csv += `${emp.employeeId},${emp.averageITSScore.toFixed(3)},${
          emp.totalAlerts
        },${emp.analysisPeriods}\n`;
      });

      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        "attachment; filename=threat-summary.csv"
      );
      return res.send(csv);
    }

    res.json(report);
  } catch (error) {
    console.error("Threat summary report error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to generate threat summary report",
    });
  }
});

// Generate employee-specific report
router.get("/employee/:employeeId", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { startDate, endDate, format = "json" } = req.query;

    const start = startDate
      ? new Date(startDate)
      : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = endDate ? new Date(endDate) : new Date();

    // Get employee analytics
    const analytics = await ThreatAnalytics.find({
      employeeId,
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      windowStart: { $gte: start },
      windowEnd: { $lte: end },
    }).sort({ windowStart: -1 });

    // Get employee alerts
    const alerts = await SystemAlert.find({
      employeeId,
      workspaceId: { $in: toWorkspaceObjectIds(req.allowedWorkspaceIds) },
      detectedAt: { $gte: start, $lte: end },
    }).sort({ detectedAt: -1 });

    if (!analytics.length) {
      return res.status(404).json({
        success: false,
        message: "No data found for this employee in the specified period",
      });
    }

    // Generate employee report
    const riskFactorResult = safeAnalyzeRiskFactors(analytics);

    const report = {
      success: true,
      reportType: "employee-detailed",
      employeeId,
      reportPeriod: { startDate: start, endDate: end },
      generatedAt: new Date(),
      summary: {
        totalAnalysisPeriods: analytics.length,
        averageITSScore:
          analytics.reduce(
            (sum, a) => sum + a.threatMetrics.averageITSScore,
            0
          ) / analytics.length,
        highestITSScore: Math.max(
          ...analytics.map((a) => a.threatMetrics.averageITSScore)
        ),
        lowestITSScore: Math.min(
          ...analytics.map((a) => a.threatMetrics.averageITSScore)
        ),
        totalAlerts: alerts.length,
        riskTrend: analytics[0]?.trendAnalysis?.riskTrend || "stable",
      },
      analytics: analytics.slice(0, 50), // Last 50 periods
      recentAlerts: alerts.slice(0, 20),
      riskFactorAnalysis: riskFactorResult.riskFactors,
      riskFactorAnalysisMeta: {
        analysis: riskFactorResult.analysis,
        message: riskFactorResult.message,
      },
    };

    res.json(report);
  } catch (error) {
    console.error("Employee report error:", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to generate employee report" });
  }
});

// Analyze risk factors helper function
function analyzeRiskFactors(analytics) {
  const factorMap = new Map();

  analytics.forEach((a) => {
    const topRiskFactors = Array.isArray(a?.topRiskFactors) ? a.topRiskFactors : [];
    topRiskFactors.forEach((rf) => {
      const current = factorMap.get(rf.factor) || {
        frequency: 0,
        totalImpact: 0,
        occurrences: 0,
      };
      factorMap.set(rf.factor, {
        frequency: current.frequency + rf.frequency,
        totalImpact: current.totalImpact + rf.averageImpact,
        occurrences: current.occurrences + 1,
      });
    });
  });

  return Array.from(factorMap.entries())
    .map(([factor, data]) => ({
      factor,
      totalFrequency: data.frequency,
      averageImpact: data.totalImpact / data.occurrences,
      occurrences: data.occurrences,
    }))
    .sort((a, b) => b.totalFrequency - a.totalFrequency);
}

export default router;


router.post("/generate", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId, sessionId, options = {} } = req.body || {};
    if (!employeeId || !sessionId) {
      return res.status(400).json({ success: false, message: "employeeId and sessionId are required" });
    }
    const result = await generateForensicReport(employeeId, sessionId, {
      ...options,
      reportedBy: req.admin?.name || req.admin?.username || req.admin?.email || "Admin",
    });
    const dateLabel = new Date(result.generatedAt).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="AdminView_Report_${String(result.employeeName).replace(/\s+/g, "_")}_${dateLabel}.pdf"`);
    return res.send(result.buffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to generate forensic report", error: error.message });
  }
});

router.get("/list", adminAuthMiddleware, async (_req, res) => {
  try {
    const reports = await GeneratedReport.find({}).sort({ generatedAt: -1 }).limit(100).lean();
    return res.json({ success: true, reports });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch generated reports", error: error.message });
  }
});
