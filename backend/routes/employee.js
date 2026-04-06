import { Router } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import employee from "../middleware/auth.js";

import validation from "../middleware/validation.js";
import EmployeeVisibleParameters from "../models/EmployeeVisibleParameters.js";
import Employee from "../models/Employee.js";
import Session from "../models/Session.js";
import { getVisibleParameters } from "../services/visibleParamsService.js";
import FullTrackingParameters from "../models/FullTrackingParameters.js";
const { employeeAuth } = employee;
const { validateQueryParams, validateEmployeePreferences } = validation;
const router = Router();
let adminSecurityConnectionPromise = null;
const DEFAULT_ADMIN_MONGODB_URI = "mongodb://localhost:27017/adminview_admin";

async function getAdminSecurityConnection() {
  if (!adminSecurityConnectionPromise) {
    const adminMongoUri =
      process.env.ADMIN_MONGODB_URI ||
      process.env.ADMIN_MONGO_URI ||
      DEFAULT_ADMIN_MONGODB_URI;

    adminSecurityConnectionPromise = mongoose
      .createConnection(adminMongoUri)
      .asPromise()
      .catch((error) => {
        adminSecurityConnectionPromise = null;
        throw error;
      });
  }

  return adminSecurityConnectionPromise;
}

const stableStringify = (value) => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
};

// Sends a "lock screen unlocked" notification to the admin who issued the lock code.
// Uses the same Resend API key already configured in backend/.env.
async function sendUnlockNotificationEmail({ adminEmail, employeeId, unlockedAt }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('[Employee] sendUnlockNotificationEmail: RESEND_API_KEY not set, skipping.');
    return;
  }
  if (!adminEmail) {
    console.warn('[Employee] sendUnlockNotificationEmail: no adminEmail provided, skipping.');
    return;
  }

  const timeStr = new Date(unlockedAt).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const from = process.env.RESEND_FROM_EMAIL || 'AdminView <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [adminEmail],
        subject: `AdminView — Lock screen unlocked by ${employeeId}`,
        html: `
          <html>
            <body style="font-family:Arial,sans-serif;background:#0f0f17;color:#e5e7eb;padding:32px;">
              <div style="max-width:480px;margin:0 auto;background:#1a1a26;border-radius:12px;padding:32px;border:1px solid #2d2d40;">
                <h2 style="margin:0 0 8px;color:#4ade80;">&#x1F513; Lock Screen Unlocked</h2>
                <p style="color:#9ca3af;margin:0 0 24px;font-size:14px;">This is an automatic notification from AdminView Security.</p>
                <table style="width:100%;border-collapse:collapse;font-size:14px;">
                  <tr>
                    <td style="padding:8px 0;color:#6b7280;width:120px;">Employee</td>
                    <td style="padding:8px 0;color:#f3f4f6;font-weight:600;">${employeeId}</td>
                  </tr>
                  <tr>
                    <td style="padding:8px 0;color:#6b7280;">Method</td>
                    <td style="padding:8px 0;color:#f3f4f6;">Code entry (by employee)</td>
                  </tr>
                  <tr>
                    <td style="padding:8px 0;color:#6b7280;">Time</td>
                    <td style="padding:8px 0;color:#f3f4f6;">${timeStr}</td>
                  </tr>
                </table>
                <p style="margin:24px 0 0;font-size:12px;color:#4b5563;">
                  The employee entered the correct 6-digit unlock code. No admin action is required.<br>
                  If you did not expect this unlock, review the audit log immediately.
                </p>
              </div>
            </body>
          </html>
        `,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.warn(`[Employee] Unlock notification email failed (${res.status}):`, body);
    } else {
      console.log(`[Employee] Unlock notification email sent to ${adminEmail} for employee ${employeeId}`);
    }
  } catch (err) {
    console.warn('[Employee] Unlock notification email threw:', err.message);
  }
}

async function logUnlockAudit(AuditLogModel, entry) {
  const prev = await AuditLogModel.findOne().sort({ createdAt: -1 }).lean();
  const prevHash = prev?.hash || "";
  const payload = {
    type: entry.type || entry.action,
    action: entry.action,
    actorId: entry.actorId || null,
    actorRole: entry.actorRole || null,
    resourceType: entry.resourceType || null,
    resourceId: entry.resourceId || null,
    reason: entry.reason || null,
    payload: entry.payload || null,
    at: new Date().toISOString(),
  };
  const hash = crypto
    .createHash("sha256")
    .update(`${prevHash}|${stableStringify(payload)}`)
    .digest("hex");

  await AuditLogModel.create({
    ...entry,
    type: entry.type || entry.action,
    prevHash,
    hash,
    at: new Date(),
  });
}

router.get("/alerts", employeeAuth, async (req, res) => {
  try {
    const { employeeId } = req.employee;
    const db = mongoose.connection.db;

    const alerts = await db
      .collection("adminAlerts")
      .find({
        employeeId,
        read: false,
        sentAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      })
      .sort({ sentAt: -1 })
      .limit(5)
      .toArray();

    res.json({ success: true, alerts });
  } catch (err) {
    console.error("[Alerts] Failed to fetch alerts:", err.message);
    res.json({ success: true, alerts: [] });
  }
});

router.post("/alerts/:alertId/read", employeeAuth, async (req, res) => {
  try {
    const db = mongoose.connection.db;
    await db.collection("adminAlerts").updateOne(
      { _id: new mongoose.Types.ObjectId(req.params.alertId) },
      { $set: { read: true, readAt: new Date() } }
    );
    res.json({ success: true });
  } catch (err) {
    res.json({ success: true });
  }
});

router.post("/verify-unlock-code", async (req, res) => {
  try {
    const { employeeId, code } = req.body || {};
    if (!employeeId || !code) {
      return res.status(400).json({
        valid: false,
        error: "employeeId and code are required",
      });
    }

    const employeeLookup = [{ employeeId: String(employeeId) }];
    if (mongoose.Types.ObjectId.isValid(String(employeeId))) {
      employeeLookup.push({ _id: new mongoose.Types.ObjectId(String(employeeId)) });
    }

    const employeeDoc = await Employee.findOne({
      $or: employeeLookup,
    })
      .select("_id employeeId")
      .lean();

    if (!employeeDoc?._id) {
      return res.status(400).json({
        valid: false,
        error: "Employee not found",
      });
    }

    const adminDb = await getAdminSecurityConnection();
    const LockCodeModel =
      adminDb.models.LockCode ||
      adminDb.model(
        "LockCode",
        new mongoose.Schema(
          {
            employeeId: mongoose.Schema.Types.ObjectId,
            code: String,
            issuedBy: mongoose.Schema.Types.ObjectId,
            issuedByEmail: String,
            reason: String,
            isUsed: Boolean,
            usedAt: Date,
            unlockedBy: String,
            createdAt: Date,
          },
          { collection: "lockcodes", strict: false },
        ),
      );
    const AuditLogModel =
      adminDb.models.AuditLog ||
      adminDb.model(
        "AuditLog",
        new mongoose.Schema(
          {
            type: String,
            action: String,
            actorId: String,
            actorRole: String,
            resourceType: String,
            resourceId: String,
            reason: String,
            payload: mongoose.Schema.Types.Mixed,
            prevHash: String,
            hash: String,
            at: Date,
          },
          { collection: "audits", strict: false, timestamps: true },
        ),
      );

    const lockCode = await LockCodeModel.findOne({
      employeeId: employeeDoc._id,
      code: String(code).trim(),
      isUsed: false,
    }).lean();

    if (!lockCode) {
      return res.status(400).json({
        valid: false,
        error: "Invalid unlock code",
      });
    }

    const unlockedAt = new Date();

    await LockCodeModel.findByIdAndUpdate(lockCode._id, {
      isUsed: true,
      usedAt: unlockedAt,
      unlockedBy: "code",
    });

    // Fire-and-forget: email the admin who issued this lock code.
    // issuedByEmail is stored directly on the LockCode at lock-time so we never
    // need a cross-DB admin user lookup (which was silently failing before).
    const adminEmail = lockCode.issuedByEmail || "";
    if (adminEmail) {
      void sendUnlockNotificationEmail({
        adminEmail,
        employeeId: employeeDoc.employeeId,
        unlockedAt,
      });
    } else {
      console.warn(`[Employee] verify-unlock-code: no issuedByEmail on lockCode ${lockCode._id} — unlock notification skipped.`);
    }

    await Session.updateMany(
      {
        employeeId: employeeDoc.employeeId,
        status: "locked",
      },
      {
        $set: {
          status: "active",
          lockReason: "",
        },
      },
    );

    await logUnlockAudit(AuditLogModel, {
      type: "employee_unlocked",
      action: "employee_unlocked",
      actorId: employeeDoc.employeeId,
      actorRole: "employee",
      resourceType: "employee",
      resourceId: employeeDoc.employeeId,
      payload: {
        unlockedBy: "code",
        lockCodeId: String(lockCode._id),
      },
    });

    return res.json({
      valid: true,
      message: "Code verified. Unlocking screen.",
    });
  } catch (error) {
    console.error("[Employee] verify unlock code failed:", error.message);
    return res.status(500).json({
      valid: false,
      error: "Unable to verify unlock code",
    });
  }
});

// Get employee dashboard data (SAFE PARAMETERS ONLY)
router.get("/dashboard", employeeAuth, async (req, res) => {
  try {

    // Get latest safe parameters for this employee
    const latestParams = await EmployeeVisibleParameters.findOne({
      employeeId: req.employee.employeeId,
    }).sort({ timestamp: -1 });

    // Get current session if exists
    const currentSession = await Session.findOne({
      employeeId: req.employee.employeeId,
      status: "active",
    }).sort({ startTime: -1 });

    // Default safe parameters if no data exists yet
    const defaultParams = {
      safeParameters: {
        typingSpeed: {
          value: 0,
          status: "normal",
          trend: "stable",
        },
        mouseSpeed: {
          value: 0,
          status: "normal",
          trend: "stable",
        },
        typingRhythm: {
          value: 0,
          status: "consistent",
          description: "Your typing pattern consistency",
        },
        sessionDuration: {
          value: 0,
          status: "normal",
          recommendation: "Start working to see your session metrics",
        },
        appUsageTime: {
          value: 0,
          topApps: [],
          recommendation: "Application usage will appear during active work",
        },
        breakPatterns: {
          lastBreak: null,
          breakFrequency: 0,
          recommendation: "Remember to take regular breaks every 30-60 minutes",
        },
      },
      systemStatus: {
        cameraEnabled: req.employee.monitoringSettings?.cameraEnabled || false,
        monitoringActive: true,
        connectionStatus: "online",
        lastSync: new Date(),
        dataQuality: "good",
      },
      wellnessIndicators: {
        overallStatus: "good",
        tip: "Welcome! Start working to see your productivity insights.",
        recommendation: "Take regular breaks and maintain good posture",
        focusLevel: "moderate",
        stressIndicators: {
          level: "low",
          suggestion: "Keep up the good work habits",
        },
        productivityTip: "Consistent work patterns lead to better productivity",
      },
      performance: {
        efficiency: "good",
        consistency: "consistent",
        improvementAreas: [],
        strengths: [],
      },
    };

    // Use actual data if available, otherwise defaults
    const dashboardData = {
      employee: req.employee.getSafeProfile(),
      parameters: latestParams || defaultParams,
      lastUpdated: latestParams?.timestamp || new Date(),
      currentSession: currentSession
        ? {
            sessionId: currentSession.sessionId,
            startTime: currentSession.startTime,
            duration: currentSession.duration,
            status: currentSession.status,
            stats: {
              totalKeystroke: currentSession.stats?.totalKeystroke || 0,
              totalMouseClicks: currentSession.stats?.totalMouseClicks || 0,
              dataPointsCollected:
                currentSession.stats?.dataPointsCollected || 0,
            },
          }
        : null,
      monitoringStatus: {
        cameraEnabled: req.employee.monitoringSettings?.cameraEnabled || false,
        behavioralTracking:
          req.employee.monitoringSettings?.behavioralTracking || false,
        screenshotFrequency:
          req.employee.monitoringSettings?.screenshotFrequency || 10,
        privacyMode: req.employee.monitoringSettings?.privacyMode || false,
      },
      workSchedule: req.employee.workSchedule,
      preferences: req.employee.preferences,
    };

    res.json({
      success: true,
      data: dashboardData,
      message: latestParams
        ? "Dashboard data loaded successfully"
        : "Welcome to your dashboard",
    });
  } catch (error) {
    console.error("Error fetching employee dashboard:", error);
    res.status(500).json({
      message: "Unable to load dashboard data",
      code: "DASHBOARD_ERROR",
    });
  }
});

// Visible parameter definitions + latest values for dynamic employee dashboard rendering
router.get("/visible-parameters", employeeAuth, async (req, res) => {
  try {
    const latestParams = await EmployeeVisibleParameters.findOne({
      employeeId: req.employee.employeeId,
    }).sort({ timestamp: -1 });
    const latestFull = await FullTrackingParameters.findOne({
      employeeId: req.employee.employeeId,
    })
      .sort({ timestamp: -1 })
      .select("behavior keystrokeDynamics mouseMovement systemUsage visualMonitoring");
    const visible = await getVisibleParameters(
      req.employee.employeeId,
      req.employee.role
    );

    const safe = latestParams?.safeParameters || {};
    const behavior = latestFull?.behavior
      ? Object.fromEntries(latestFull.behavior)
      : {};
    const values = {
      typingSpeed: safe?.typingSpeed?.value ?? null,
      mouseSpeed: safe?.mouseSpeed?.value ?? null,
      typingRhythm: safe?.typingRhythm?.value ?? null,
      sessionDuration: safe?.sessionDuration?.value ?? null,
      appUsageTime: safe?.appUsageTime?.value ?? null,
      breakPatterns: safe?.breakPatterns?.breakFrequency ?? null,
      copyPasteActivity:
        behavior.copyPasteActivity ??
        latestFull?.systemUsage?.copyPasteActivity ??
        null,
      clickCount: behavior.clickCount ?? null,
      scrollCount: behavior.scrollCount ?? null,
      activeWindowTitle:
        behavior.activeWindowTitle ??
        latestFull?.visualMonitoring?.activeWindow ??
        null,
      appsUsed: behavior.appsUsed ?? latestFull?.systemUsage?.applicationPatterns?.length ?? null,
      keystrokes: behavior.keystrokes ?? null,
      avgDwellTimeMs: behavior.avgDwellTimeMs ?? null,
      avgFlightTimeMs: behavior.avgFlightTimeMs ?? null,
      typingRhythmScore: behavior.typingRhythmScore ?? null,
      focusScore: behavior.focusScore ?? null,
      activeMs: behavior.activeMs ?? null,
      idleMs: behavior.idleMs ?? null,
      blurCount: behavior.blurCount ?? null,
      focusCount: behavior.focusCount ?? null,
      fileUploadCount: behavior.fileUploadCount ?? null,
      downloadCount: behavior.downloadCount ?? null,
      clipboardMetadata: behavior.clipboardMetadata ?? null,
      recentFileEvents: behavior.recentFileEvents ?? null,
    };

    const items = visible.map((v) => ({
      key: v.key,
      label: v.label || v.key,
      group: v.group || "behavior",
      unit: v.unit || "",
      enabled: v.enabled !== false,
    }));
    const enabledKeys = new Set(items.filter((i) => i.enabled).map((i) => i.key));
    const filteredValues = Object.fromEntries(
      Object.entries(values).filter(([key]) => enabledKeys.has(key))
    );

    res.json({
      success: true,
      items,
      values: filteredValues,
      note: "Some parameters require desktop agent support and are not available in browser-only mode.",
    });
  } catch (error) {
    console.error("Error fetching visible parameters:", error);
    res.status(500).json({
      success: false,
      message: "Unable to load visible parameters",
      code: "VISIBLE_PARAMETERS_ERROR",
    });
  }
});

// Get employee's safe parameter history
router.get(
  "/parameters/history",
  employeeAuth,
  validateQueryParams,
  async (req, res) => {
    try {
      const { timeRange = "24h", limit = 50, parameter } = req.query;
      let startDate;
      switch (timeRange) {
        case "1h":
          startDate = new Date(Date.now() - 60 * 60 * 1000);
          break;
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
          startDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
      }

      const parameterHistory = await EmployeeVisibleParameters.find({
        employeeId: req.employee.employeeId,
        timestamp: { $gte: startDate },
      })
        .sort({ timestamp: -1 })
        .limit(parseInt(limit))
        .select(
          "safeParameters systemStatus wellnessIndicators timestamp performance"
        );

      // Process data for charts/graphs
      const chartData = {
        typingSpeed: parameterHistory.map((p) => ({
          timestamp: p.timestamp,
          value: p.safeParameters?.typingSpeed?.value || 0,
          status: p.safeParameters?.typingSpeed?.status || "normal",
        })),
        mouseSpeed: parameterHistory.map((p) => ({
          timestamp: p.timestamp,
          value: p.safeParameters?.mouseSpeed?.value || 0,
          status: p.safeParameters?.mouseSpeed?.status || "normal",
        })),
        sessionDuration: parameterHistory.map((p) => ({
          timestamp: p.timestamp,
          value: p.safeParameters?.sessionDuration?.value || 0,
          status: p.safeParameters?.sessionDuration?.status || "normal",
        })),
        focusLevel: parameterHistory.map((p) => ({
          timestamp: p.timestamp,
          level: p.wellnessIndicators?.focusLevel || "moderate",
          overallStatus: p.wellnessIndicators?.overallStatus || "good",
        })),
        efficiency: parameterHistory.map((p) => ({
          timestamp: p.timestamp,
          efficiency: p.performance?.efficiency || "good",
          consistency: p.performance?.consistency || "consistent",
        })),
      };

      // Calculate trends and statistics
      const statistics = {
        totalDataPoints: parameterHistory.length,
        averageTypingSpeed:
          chartData.typingSpeed.length > 0
            ? Math.round(
                (chartData.typingSpeed.reduce(
                  (sum, item) => sum + item.value,
                  0
                ) /
                  chartData.typingSpeed.length) *
                  10
              ) / 10
            : 0,
        averageMouseSpeed:
          chartData.mouseSpeed.length > 0
            ? Math.round(
                (chartData.mouseSpeed.reduce(
                  (sum, item) => sum + item.value,
                  0
                ) /
                  chartData.mouseSpeed.length) *
                  10
              ) / 10
            : 0,
        totalSessionTime: chartData.sessionDuration.reduce(
          (sum, item) => sum + item.value,
          0
        ),
        mostCommonFocusLevel: "moderate",
        dataQuality:
          parameterHistory.length > 10
            ? "good"
            : parameterHistory.length > 5
            ? "fair"
            : "limited",
      };

      res.json({
        success: true,
        timeRange,
        chartData: parameter
          ? { [parameter]: chartData[parameter] }
          : chartData,
        statistics,
        totalDataPoints: parameterHistory.length,
        message: `Retrieved ${parameterHistory.length} data points for the last ${timeRange}`,
      });
    } catch (error) {
      console.error("Error fetching parameter history:", error);
      res.status(500).json({
        message: "Unable to load parameter history",
        code: "HISTORY_ERROR",
      });
    }
  }
);

// Get employee profile
router.get("/profile", employeeAuth, async (req, res) => {
  try {

    const profile = req.employee.getSafeProfile();

    // Add additional safe statistics
    const additionalStats = {
      accountAge: Math.ceil(
        (Date.now() - req.employee.createdAt) / (1000 * 60 * 60 * 24)
      ), // days
      isOnline: req.employee.isCurrentlyOnline(),
      lastSeenHours: Math.ceil(
        (Date.now() - req.employee.lastActivity) / (1000 * 60 * 60)
      ),
    };

    res.json({
      success: true,
      profile: {
        ...profile,
        additionalStats,
      },
    });
  } catch (error) {
    console.error("Error fetching employee profile:", error);
    res.status(500).json({
      message: "Unable to load profile data",
      code: "PROFILE_ERROR",
    });
  }
});

// Update employee monitoring preferences (limited options)
router.patch(
  "/preferences",
  employeeAuth,
  validateEmployeePreferences,
  async (req, res) => {
    try {
      const { workSchedule, preferences } = req.body;


      const updateData = {};

      // Allow employees to update their work schedule
      if (workSchedule) {
        updateData.workSchedule = {
          startTime:
            workSchedule.startTime || req.employee.workSchedule.startTime,
          endTime: workSchedule.endTime || req.employee.workSchedule.endTime,
          timezone: workSchedule.timezone || req.employee.workSchedule.timezone,
          workDays: workSchedule.workDays || req.employee.workSchedule.workDays,
        };
      }

      // Allow employees to update personal preferences
      if (preferences) {
        updateData.preferences = {
          language: preferences.language || req.employee.preferences.language,
          theme: preferences.theme || req.employee.preferences.theme,
          notifications: {
            email:
              preferences.notifications?.email !== undefined
                ? preferences.notifications.email
                : req.employee.preferences.notifications.email,
            browser:
              preferences.notifications?.browser !== undefined
                ? preferences.notifications.browser
                : req.employee.preferences.notifications.browser,
            wellness:
              preferences.notifications?.wellness !== undefined
                ? preferences.notifications.wellness
                : req.employee.preferences.notifications.wellness,
          },
        };
      }

      const employee = await Employee.findByIdAndUpdate(
        req.employee._id,
        updateData,
        {
          new: true,
          runValidators: true,
        }
      ).select("-password");

      res.json({
        success: true,
        message: "Preferences updated successfully",
        employee: employee.getSafeProfile(),
      });
    } catch (error) {
      console.error("Error updating employee preferences:", error);
      res.status(500).json({
        message: "Unable to update preferences",
        code: "PREFERENCES_ERROR",
      });
    }
  }
);

// Get employee wellness tips and recommendations
router.get("/wellness", employeeAuth, async (req, res) => {
  try {

    // Get latest parameters for personalized tips
    const latestParams = await EmployeeVisibleParameters.findOne({
      employeeId: req.employee.employeeId,
    }).sort({ timestamp: -1 });

    // Generate personalized wellness tips
    const wellnessTips = [];
    const recommendations = [];

    // Base wellness tips
    const baseTips = [
      {
        category: "posture",
        title: "Maintain Good Posture",
        tip: "Keep your back straight and feet flat on the floor",
        recommendation: "Check your posture every 30 minutes",
        icon: "🪑",
      },
      {
        category: "eyes",
        title: "20-20-20 Rule",
        tip: "Every 20 minutes, look at something 20 feet away for 20 seconds",
        recommendation: "Set a reminder to follow this rule",
        icon: "👁️",
      },
      {
        category: "breaks",
        title: "Take Regular Breaks",
        tip: "Take a 5-minute break every hour",
        recommendation: "Stand up, stretch, or take a short walk",
        icon: "⏰",
      },
      {
        category: "hydration",
        title: "Stay Hydrated",
        tip: "Drink water regularly throughout the day",
        recommendation: "Keep a water bottle at your desk",
        icon: "💧",
      },
      {
        category: "lighting",
        title: "Proper Lighting",
        tip: "Ensure adequate lighting to reduce eye strain",
        recommendation: "Position your screen to avoid glare",
        icon: "💡",
      },
    ];

    wellnessTips.push(...baseTips);

    // Add personalized tips based on latest parameters
    if (latestParams) {
      const typingSpeed = latestParams.safeParameters?.typingSpeed?.value;
      const sessionDuration =
        latestParams.safeParameters?.sessionDuration?.value;
      const focusLevel = latestParams.wellnessIndicators?.focusLevel;

      if (typingSpeed > 100) {
        wellnessTips.push({
          category: "typing",
          title: "Slow Down Your Typing",
          tip: "Very high typing speed can lead to fatigue and errors",
          recommendation: "Take micro-breaks between intensive typing sessions",
          icon: "⌨️",
          personalized: true,
        });
      }

      if (sessionDuration > 240) {
        // More than 4 hours
        wellnessTips.push({
          category: "session",
          title: "Long Work Session Detected",
          tip: "Extended work sessions can reduce productivity",
          recommendation: "Consider taking a longer break or switching tasks",
          icon: "⏳",
          personalized: true,
        });
      }

      if (focusLevel === "low") {
        wellnessTips.push({
          category: "focus",
          title: "Improve Focus",
          tip: "Your focus level seems lower than usual",
          recommendation:
            "Try eliminating distractions or changing your environment",
          icon: "🎯",
          personalized: true,
        });
      }
    }

    // Current wellness status
    const currentStatus = latestParams?.wellnessIndicators || {
      overallStatus: "good",
      tip: "Keep up the good work!",
      focusLevel: "moderate",
      stressIndicators: {
        level: "low",
        suggestion: "Continue maintaining healthy work habits",
      },
    };

    // Daily wellness goals
    const dailyGoals = [
      {
        goal: "Take at least 8 breaks during the workday",
        progress: 0.6,
        unit: "breaks",
      },
      {
        goal: "Maintain consistent typing rhythm",
        progress: 0.8,
        unit: "consistency",
      },
      { goal: "Keep focus level above moderate", progress: 0.7, unit: "focus" },
      {
        goal: "Limit continuous work to under 2 hours",
        progress: 0.9,
        unit: "sessions",
      },
    ];

    res.json({
      success: true,
      currentStatus,
      wellnessTips,
      dailyGoals,
      personalizedTipsCount: wellnessTips.filter((tip) => tip.personalized)
        .length,
      lastUpdated: latestParams?.timestamp || new Date(),
    });
  } catch (error) {
    console.error("Error fetching wellness tips:", error);
    res.status(500).json({
      message: "Unable to load wellness information",
      code: "WELLNESS_ERROR",
    });
  }
});

// Get current session information
router.get("/session/current", employeeAuth, async (req, res) => {
  try {

    const currentSession = await Session.findOne({
      employeeId: req.employee.employeeId,
      status: "active",
    }).sort({ startTime: -1 });

    if (!currentSession) {
      return res.json({
        success: true,
        hasActiveSession: false,
        message: "No active session found",
        recommendation: "Start a new monitoring session to begin tracking",
      });
    }

    // Check if session is expired
    if (currentSession.isExpired()) {
      currentSession.status = "expired";
      currentSession.endTime = new Date();
      await currentSession.save();

      return res.json({
        success: true,
        hasActiveSession: false,
        message: "Previous session expired",
        expiredSession: {
          sessionId: currentSession.sessionId,
          duration: currentSession.duration,
          endTime: currentSession.endTime,
        },
        recommendation: "Start a new session to continue monitoring",
      });
    }

    res.json({
      success: true,
      hasActiveSession: true,
      session: currentSession.getEmployeeSummary(),
    });
  } catch (error) {
    console.error("Error fetching current session:", error);
    res.status(500).json({
      message: "Unable to load session information",
      code: "SESSION_ERROR",
    });
  }
});

// Get productivity insights (safe data only)
router.get("/insights", employeeAuth, async (req, res) => {
  try {
    const { timeRange = "7d" } = req.query;

    let startDate;
    switch (timeRange) {
      case "1d":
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

    // Get parameter history for insights
    const parameterHistory = await EmployeeVisibleParameters.find({
      employeeId: req.employee.employeeId,
      timestamp: { $gte: startDate },
    }).sort({ timestamp: -1 });

    if (parameterHistory.length === 0) {
      return res.json({
        success: true,
        insights: {
          summary: "Not enough data yet",
          message: "Continue working to generate productivity insights",
          recommendations: [
            "Start a monitoring session",
            "Work for at least a few hours to generate meaningful insights",
          ],
        },
        timeRange,
        dataPoints: 0,
      });
    }

    // Calculate insights
    const typingSpeeds = parameterHistory
      .map((p) => p.safeParameters?.typingSpeed?.value)
      .filter((speed) => speed > 0);

    const sessionDurations = parameterHistory
      .map((p) => p.safeParameters?.sessionDuration?.value)
      .filter((duration) => duration > 0);

    const consistencyScore =
      typingSpeeds.length > 1
        ? (() => {
            const avg =
              typingSpeeds.reduce((a, b) => a + b, 0) / typingSpeeds.length;
            const variance =
              typingSpeeds.reduce((sum, val) => sum + (val - avg) ** 2, 0) /
              typingSpeeds.length;
            const std = Math.sqrt(variance);
            const cv = avg > 0 ? std / avg : 1;
            return Math.max(0, Math.min(1, Number((1 - cv).toFixed(3))));
          })()
        : 0.7;

    const hourBuckets = {};
    parameterHistory.forEach((p) => {
      const ts = p?.timestamp ? new Date(p.timestamp) : null;
      if (!ts || Number.isNaN(ts.getTime())) return;
      const hour = `${String(ts.getHours()).padStart(2, "0")}:00`;
      hourBuckets[hour] = (hourBuckets[hour] || 0) + 1;
    });

    const mostProductiveHours = Object.entries(hourBuckets)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([h]) => `${h}-${String((parseInt(h, 10) + 1) % 24).padStart(2, "0")}:00`);

    const dayBuckets = {};
    parameterHistory.forEach((p) => {
      const ts = p?.timestamp ? new Date(p.timestamp) : null;
      if (!ts || Number.isNaN(ts.getTime())) return;
      const day = ts.toLocaleDateString("en-us", { weekday: "long" });
      dayBuckets[day] = (dayBuckets[day] || 0) + 1;
    });

    const peakPerformanceDays = Object.entries(dayBuckets)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([day]) => day);

    const insights = {
      productivity: {
        averageTypingSpeed:
          typingSpeeds.length > 0
            ? Math.round(
                typingSpeeds.reduce((a, b) => a + b, 0) / typingSpeeds.length
              )
            : 0,
        averageSessionDuration:
          sessionDurations.length > 0
            ? Math.round(
                sessionDurations.reduce((a, b) => a + b, 0) /
                  sessionDurations.length
              )
            : 0,
        consistencyScore,
        trend: "stable",
      },
      patterns: {
        mostProductiveHours:
          mostProductiveHours.length > 0 ? mostProductiveHours : ["Not enough data"],
        averageBreakFrequency:
          parameterHistory.reduce(
            (sum, p) => sum + (p.safeParameters?.breakPatterns?.breakFrequency || 0),
            0
          ) / Math.max(parameterHistory.length, 1),
        peakPerformanceDays:
          peakPerformanceDays.length > 0 ? peakPerformanceDays : ["Not enough data"],
      },
      recommendations: [],
      achievements: [],
    };

    // Generate personalized recommendations
    if (insights.productivity.averageTypingSpeed < 40) {
      insights.recommendations.push(
        "Consider taking typing practice to improve speed"
      );
    } else if (insights.productivity.averageTypingSpeed > 100) {
      insights.recommendations.push(
        "Great typing speed! Remember to take breaks to avoid fatigue"
      );
    }

    if (insights.productivity.averageSessionDuration > 180) {
      insights.recommendations.push(
        "Consider shorter, more frequent work sessions"
      );
    }

    // Add achievements based on performance
    if (insights.productivity.consistencyScore > 0.8) {
      insights.achievements.push(
        "🎯 Consistency Champion - Maintaining steady work patterns"
      );
    }

    if (typingSpeeds.length > 20) {
      insights.achievements.push(
        "📊 Data Contributor - Providing valuable tracking data"
      );
    }

    res.json({
      success: true,
      insights,
      timeRange,
      dataPoints: parameterHistory.length,
      lastUpdated: new Date(),
    });
  } catch (error) {
    console.error("Error fetching productivity insights:", error);
    res.status(500).json({
      message: "Unable to generate productivity insights",
      code: "INSIGHTS_ERROR",
    });
  }
});

export default router;
