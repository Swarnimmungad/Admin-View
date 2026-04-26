import express from "express";
import mongoose from "mongoose";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { workspaceScope } from "../middleware/workspaceScope.js";
import DataSyncService from "../services/DataSync.js";
import SystemAlert from "../models/SystemAlerts.js";
import EvidenceArtifact from "../models/EvidenceArtifact.js";
import Event from "../models/Event.js";
import ITSScore from "../models/ITSScore.js";
import {
  buildWorkspaceFilter,
  buildWorkspaceMatch,
  ensureEmployeeWorkspaceAccess,
} from "../services/workspaceQueries.js";

const router = express.Router();
const dataSyncService = new DataSyncService();
router.use(adminAuthMiddleware, workspaceScope);
const ACTIVE_THRESHOLD_MS = 10 * 1000;
const FILE_EVENT_TYPES = [
  "file_opened",
  "file_closed",
  "file_modified",
];
const TERMINAL_EVENT_TYPES = [
  "terminal_detected",
  "terminal_command_detected",
  "terminal_command_blocked",
  "process_activity",
];

// Wait for DataSync to be ready
const waitForDataSync = () => {
  return new Promise((resolve) => {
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
};

const buildPresenceFromEmployee = (employee, session = null) => {
  const candidateTimestamps = [
    employee?.lastSeen,
    employee?.lastActivity,
    session?.lastHeartbeat,
    session?.updatedAt,
    session?.startTime,
  ]
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((value) => !Number.isNaN(value.getTime()));

  const lastSeenDate = candidateTimestamps.length
    ? new Date(Math.max(...candidateTimestamps.map((value) => value.getTime())))
    : null;
  const lastSeenAt = lastSeenDate ? lastSeenDate.toISOString() : null;
  const lastSeenAge = lastSeenDate
    ? Date.now() - lastSeenDate.getTime()
    : Number.POSITIVE_INFINITY;
  const sessionLooksActive =
    session?.status === "active" && lastSeenAge < ACTIVE_THRESHOLD_MS;
  const isActive =
    sessionLooksActive ||
    (employee?.isOnline === true && lastSeenAge < ACTIVE_THRESHOLD_MS);

  if (employee?.isOnline === true && !sessionLooksActive && lastSeenAge >= ACTIVE_THRESHOLD_MS) {
    Promise.resolve(
      employee.updateOne({ $set: { isOnline: false } })
    ).catch((err) => console.error("[isOnline fix]", err));
  }

  console.log(
    `[EmployeeStatus] ${employee?.employeeId}: lastSeen=${lastSeenAt || "null"}, age=${
      lastSeenAt
        ? `${Math.round(lastSeenAge / 1000)}s`
        : "never"
    }, isActive=${isActive}`
  );

  return { lastSeen: lastSeenAt, isActive };
};

const getEmployeeWorkflowEventModel = () => {
  const connection = dataSyncService.employeeDB;
  if (!connection) {
    throw new Error("Employee DB connection unavailable");
  }

  if (connection.models.WorkflowEventAdminView) {
    return connection.models.WorkflowEventAdminView;
  }

  const schema = new mongoose.Schema(
    {
      employeeId: String,
      sessionId: String,
      timestamp: Number,
      detectedWorkflow: String,
      riskIndicators: [String],
      confidenceScore: Number,
      frameDescription: String,
      moodSignal: mongoose.Schema.Types.Mixed,
    },
    { collection: "workflow_events", strict: false }
  );

  return connection.model("WorkflowEventAdminView", schema);
};

const getEmployeeConsentModel = () => {
  const connection = dataSyncService.employeeDB;
  if (!connection) {
    throw new Error("Employee DB connection unavailable");
  }

  if (connection.models.ConsentAdminView) {
    return connection.models.ConsentAdminView;
  }

  const schema = new mongoose.Schema(
    {
      orgId: String,
      userId: String,
      deviceId: String,
      consentEnabled: Boolean,
      scopes: mongoose.Schema.Types.Mixed,
      lastUpdatedAt: Date,
      enabledAt: Date,
      disabledAt: Date,
    },
    { collection: "consents", strict: false }
  );

  return connection.model("ConsentAdminView", schema);
};

// Get all employees with dashboard data
router.get("/", adminAuthMiddleware, async (req, res) => {
  try {
    const { limit = 50, search = "", department = "", status = "" } = req.query;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const Session = dataSyncService.employeeModels.Session;

    // Build query filters
    const filters = {
      isActive: true,
      ...buildWorkspaceFilter(req),
    };

    if (search) {
      filters.$or = [
        { name: { $regex: search, $options: "i" } },
        { employeeId: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    if (department) {
      filters.department = department;
    }

    if (status) {
      filters.status = status;
    }

    const employees = await Employee.find(filters)
      .select("-password")
      .sort({ lastActivity: -1 })
      .limit(parseInt(limit));

    // Get active sessions for each employee
    const employeeData = await Promise.all(
      employees.map(async (emp) => {
        const [activeSessions, latestItsSignal] = await Promise.all([
          Session.countDocuments({
            employeeId: emp.employeeId,
            status: "active",
          }),
          ITSScore.findOne({ employeeId: emp.employeeId }).sort({ timestamp: -1 }).lean(),
        ]);
        const latestActiveSession = await Session.findOne({
          employeeId: emp.employeeId,
          status: "active",
        })
          .sort({ lastHeartbeat: -1, updatedAt: -1, startTime: -1 })
          .select("sessionId status lastHeartbeat updatedAt startTime")
          .lean();
        const presence = buildPresenceFromEmployee(emp, latestActiveSession);

        return {
          employeeId: emp.employeeId,
          name: emp.name,
          email: emp.email,
          department: emp.department,
          position: emp.position,
          status: emp.status,
          riskLevel: emp.riskLevel,
          itsScore: emp.itsScore,
          lastActivity: emp.lastActivity,
          lastSeen: presence.lastSeen,
          statistics: emp.statistics,
          isActive: presence.isActive,
          activeSessions: activeSessions,
          workSchedule: emp.workSchedule,
          monitoringSettings: emp.monitoringSettings,
          latestItsSignal: latestItsSignal || null,
        };
      })
    );
    res.json({
      success: true,
      employees: employeeData,
      total: employeeData.length,
    });
  } catch (error) {
    console.error("Get employees error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get employees list",
    });
  }
});

// Get employee details with full profile
router.get("/:employeeId", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const Session = dataSyncService.employeeModels.Session;
    const FullTrackingParameters =
      dataSyncService.employeeModels.FullTrackingParameters;
    const WorkflowEvent = getEmployeeWorkflowEventModel();
    const Consent = getEmployeeConsentModel();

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

    // Get additional statistics
    const [
      activeSessions,
      totalSessions,
      recentTracking,
      alertsCount,
      activeSession,
      latestItsSignal,
      latestConsent,
      recentItsHistory,
    ] = await Promise.all([
      Session.countDocuments({ employeeId, status: "active" }),
      Session.countDocuments({ employeeId }),
      FullTrackingParameters.countDocuments({
        employeeId,
        timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      }),
      SystemAlert.countDocuments({ employeeId, status: "new" }),
      Session.findOne({ employeeId, status: "active" })
        .sort({ startTime: -1 })
        .lean(),
      ITSScore.findOne({ employeeId })
        .sort({ timestamp: -1 })
        .lean(),
      Consent.findOne({ userId: employeeId })
        .sort({ lastUpdatedAt: -1, updatedAt: -1, createdAt: -1 })
        .lean(),
      ITSScore.find({ employeeId })
        .sort({ timestamp: -1 })
        .limit(80)
        .lean(),
    ]);

    const activeSessionId = activeSession?.sessionId || null;

    const [recentWorkflowEvents, latestMoodEvent] = activeSessionId
      ? await Promise.all([
          WorkflowEvent.find({ employeeId, sessionId: activeSessionId })
            .sort({ timestamp: -1 })
            .limit(8)
            .lean(),
          WorkflowEvent.findOne({
            employeeId,
            moodSignal: { $exists: true, $ne: null },
          })
            .sort({ timestamp: -1 })
            .lean(),
        ])
      : await Promise.all([
          [],
          WorkflowEvent.findOne({
            employeeId,
            moodSignal: { $exists: true, $ne: null },
          })
            .sort({ timestamp: -1 })
            .lean(),
        ]);
    const presence = buildPresenceFromEmployee(employee, activeSession);

    const webcamConsentEnabled = Boolean(
      latestConsent?.consentEnabled && latestConsent?.scopes?.webcam === true
    );
    const screenshotConsentEnabled = Boolean(
      latestConsent?.consentEnabled &&
        latestConsent?.scopes?.screenshots === true
    );

    const cameraAvailable = Boolean(
      activeSession?.cameraAvailability?.camera_available ||
      latestMoodEvent?.moodSignal ||
      (presence.isActive && webcamConsentEnabled)
    );
    const cameraDisabledReason =
      activeSession?.cameraAvailability?.camera_disabled_reason ||
      "no_camera_detected";
    const screenShareAvailable = Boolean(
      screenshotConsentEnabled ||
        (Array.isArray(recentWorkflowEvents) && recentWorkflowEvents.length > 0)
    );

    res.json({
      success: true,
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        department: employee.department,
        position: employee.position,
        status: employee.status,
        riskLevel: employee.riskLevel,
        itsScore: employee.itsScore,
        lastActivity: employee.lastActivity,
        lastSeen: presence.lastSeen,
        workSchedule: employee.workSchedule,
        monitoringSettings: employee.monitoringSettings,
        personalInfo: employee.personalInfo,
        preferences: employee.preferences,
        cameraAvailable,
        cameraStatus: {
          isAvailable: cameraAvailable,
          disabledReason: cameraDisabledReason,
          lastUpdatedAt:
            activeSession?.cameraAvailability?.lastUpdatedAt ||
            latestConsent?.lastUpdatedAt ||
            activeSession?.updatedAt ||
            null,
        },
        screenStatus: {
          isAvailable: screenShareAvailable,
          lastUpdatedAt:
            latestConsent?.lastUpdatedAt ||
            activeSession?.updatedAt ||
            activeSession?.startTime ||
            null,
        },
        monitoringScopes: {
          webcamEnabled: webcamConsentEnabled,
          screenshotsEnabled: screenshotConsentEnabled,
          consentEnabled: Boolean(latestConsent?.consentEnabled),
          lastUpdatedAt: latestConsent?.lastUpdatedAt || null,
        },
        activeSessionId,
        latestMoodSignal: latestMoodEvent?.moodSignal
          ? {
              ...latestMoodEvent.moodSignal,
              sessionId: activeSessionId,
              timestamp: latestMoodEvent.timestamp || latestMoodEvent.createdAt,
              recordedAt: latestMoodEvent.createdAt || null,
            }
          : null,
        latestItsSignal: latestItsSignal || null,
        recentItsHistory: (recentItsHistory || [])
          .slice()
          .reverse()
          .map((item) => ({
            timestamp: item?.timestamp || item?.createdAt || null,
            itsScoreFinal: Number(item?.itsScoreFinal ?? item?.its_score ?? 0),
            itsScoreRaw: Number(item?.itsScoreRaw ?? item?.its_score ?? 0),
            phoneBoost: Number(item?.phoneBoost || 0),
            headPoseBoost: item?.headPoseBoost || null,
            zeroDayBoost: Number(item?.zeroDayBoost || 0),
            dnaBoost: Number(item?.dnaBoost || 0),
            browserExfilBoost: Number(item?.browserExfilBoost || 0),
            collusionBoost: Number(item?.collusionBoost || 0),
          })),
        recentWorkflowEvents: (recentWorkflowEvents || []).map((event) => ({
          id: String(event._id),
          timestamp: event.timestamp || event.createdAt,
          sessionId: event.sessionId || activeSessionId,
          detectedWorkflow: event.detectedWorkflow || "screen_analysis",
          riskIndicators: event.riskIndicators || [],
          confidenceScore: event.confidenceScore || 0,
          frameDescription: event.frameDescription || "",
          moodSignal: event.moodSignal || null,
        })),
        statistics: {
          ...employee.statistics,
          activeSessions,
          totalSessions,
          recentDataPoints: recentTracking,
          pendingAlerts: alertsCount,
        },
        isActive: presence.isActive,
        createdAt: employee.createdAt,
        updatedAt: employee.updatedAt,
      },
    });
  } catch (error) {
    console.error("Get employee error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get employee details",
    });
  }
});

// Get employee tracking data (FullTrackingParameters)
router.get(
  "/:employeeId/tracking-data",
  adminAuthMiddleware,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const {
        limit = 50,
        page = 1,
        sessionId = "",
        timeRange = "24h",
        sortBy = "timestamp",
        sortOrder = "desc",
      } = req.query;

      await waitForDataSync();
      const FullTrackingParameters =
        dataSyncService.employeeModels.FullTrackingParameters;

      const allowedEmployee = await ensureEmployeeWorkspaceAccess(
        dataSyncService.employeeModels.Employee,
        employeeId,
        req.allowedWorkspaceIds,
      );
      if (!allowedEmployee) {
        return res.status(404).json({
          success: false,
          message: "Employee not found",
        });
      }

      // Build query filters
      const filters = { employeeId };

      if (sessionId) {
        filters.sessionId = sessionId;
      }

      // Add time range filter
      if (timeRange !== "all") {
        let timeAgo;
        switch (timeRange) {
          case "1h":
            timeAgo = new Date(Date.now() - 60 * 60 * 1000);
            break;
          case "24h":
            timeAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
            break;
          case "7d":
            timeAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            break;
          case "30d":
            timeAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            break;
          default:
            timeAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        }
        filters.timestamp = { $gte: timeAgo };
      }

      const skip = (parseInt(page) - 1) * parseInt(limit);
      const sortOptions = {};
      sortOptions[sortBy] = sortOrder === "desc" ? -1 : 1;

      const [trackingData, totalCount] = await Promise.all([
        FullTrackingParameters.find(filters)
          .sort(sortOptions)
          .skip(skip)
          .limit(parseInt(limit)),
        FullTrackingParameters.countDocuments(filters),
      ]);

      // Calculate analytics
      const analytics = {
        totalRecords: totalCount,
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalCount / parseInt(limit)),
        averageITSScore:
          trackingData.length > 0
            ? trackingData.reduce(
                (sum, record) => sum + (record.itsScore?.value || 0),
                0
              ) / trackingData.length
            : 0,
        highRiskCount: trackingData.filter(
          (record) => (record.itsScore?.value || 0) >= 0.7
        ).length,
        uniqueSessions: [
          ...new Set(trackingData.map((record) => record.sessionId)),
        ].length,
      };
      res.json({
        success: true,
        data: trackingData,
        analytics,
        pagination: {
          currentPage: analytics.currentPage,
          totalPages: analytics.totalPages,
          totalRecords: analytics.totalRecords,
          limit: parseInt(limit),
        },
      });
    } catch (error) {
      console.error("Get employee tracking data error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to get employee tracking data",
        error: error.message,
      });
    }
  }
);

// Get employee screenshots
router.get(
  "/:employeeId/screenshots",
  adminAuthMiddleware,
  async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { limit = 20, page = 1, eventId = "", riskLevel = "" } = req.query;
      const limitNum = Math.max(1, parseInt(limit, 10) || 20);
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const skip = (pageNum - 1) * limitNum;

      await waitForDataSync();
      const Employee = dataSyncService.employeeModels.Employee;
      const allowedEmployee = await ensureEmployeeWorkspaceAccess(
        Employee,
        employeeId,
        req.allowedWorkspaceIds,
      );
      if (!allowedEmployee) {
        return res.status(404).json({
          success: false,
          message: "Employee not found",
        });
      }

      const filters = {
        userId: employeeId,
      };
      if (eventId) {
        filters.event_id = eventId;
      }

      const [artifacts, totalRecords] = await Promise.all([
        EvidenceArtifact.find(filters)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
        EvidenceArtifact.countDocuments(filters),
      ]);

      const eventIds = artifacts
        .map((a) => a.eventId)
        .filter(Boolean);
      const eventDocs = eventIds.length
        ? await Event.find({ event_id: { $in: eventIds } })
            .select(
              "event_id severity window_title app_name snapshot.safe_signals"
            )
            .lean()
        : [];

      const eventById = new Map(eventDocs.map((e) => [e.event_id, e]));
      const severityToScore = {
        low: 0.2,
        medium: 0.5,
        high: 0.75,
        critical: 0.95,
      };

      const screenshots = artifacts
        .map((artifact) => {
          const ev = artifact.eventId ? eventById.get(artifact.eventId) : null;
          const resolvedRiskLevel = ev?.severity || "low";
          return {
            id: artifact.artifactId || String(artifact._id),
            artifactId: artifact.artifactId || String(artifact._id),
            timestamp: artifact.createdAt,
            eventId: artifact.eventId || null,
            sessionId: null,
            filePath: artifact.storagePath,
            riskScore: severityToScore[resolvedRiskLevel] || 0.2,
            riskLevel: resolvedRiskLevel,
            activeWindow: ev?.window_title || ev?.app_name || "Unknown",
            ocrKeywords: artifact.ocr?.keywords || [],
            redacted: artifact.redacted !== false,
            safeSignals: ev?.snapshot?.safe_signals || null,
          };
        })
        .filter((s) => !riskLevel || s.riskLevel === riskLevel);

      res.json({
        success: true,
        screenshots,
        pagination: {
          currentPage: pageNum,
          totalPages: Math.ceil(totalRecords / limitNum),
          totalRecords,
          limit: limitNum,
        },
      });
    } catch (error) {
      console.error("Get screenshots error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to get employee screenshots",
        error: error.message,
      });
    }
  }
);

// Get employee sessions
router.get("/:employeeId/sessions", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { limit = 20, status = "", timeRange = "7d" } = req.query;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const Session = dataSyncService.employeeModels.Session;

    const allowedEmployee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );
    if (!allowedEmployee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    // Build query filters
    const filters = { employeeId };

    if (status) {
      filters.status = status;
    }

    // Add time range filter
    if (timeRange !== "all") {
      let timeAgo;
      switch (timeRange) {
        case "24h":
          timeAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
          break;
        case "7d":
          timeAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          break;
        case "30d":
          timeAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          break;
        default:
          timeAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      }
      filters.startTime = { $gte: timeAgo };
    }

    const sessions = await Session.find(filters)
      .sort({ startTime: -1 })
      .limit(parseInt(limit));
    res.json({
      success: true,
      sessions,
      total: sessions.length,
    });
  } catch (error) {
    console.error("Get employee sessions error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get employee sessions",
      error: error.message,
    });
  }
});

// Get employee security events (desktop agent + security telemetry)
router.get("/:employeeId/security-events", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { limit = 50 } = req.query;
    const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const allowedEmployee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );
    if (!allowedEmployee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const FullTrackingParameters = dataSyncService.employeeModels.FullTrackingParameters;

    const events = await Event.find({
      user_id: employeeId,
      event_type: {
        $in: [
          "agent_telemetry",
          "terminal_detected",
          "terminal_command_detected",
          "terminal_command_blocked",
          "usb_activity",
          "screen_recording_detected",
          "compression_tool_detected",
          "security_lock_state_changed",
          "process_activity",
          ...FILE_EVENT_TYPES,
        ],
      },
    })
      .sort({ ts: -1 })
      .limit(limitNum)
      .lean();

    const clipboardDocs = await FullTrackingParameters.find({
      employeeId,
    })
      .sort({ timestamp: -1 })
      .limit(20)
      .select("timestamp sessionId behavior.clipboardMetadata behavior.copyPasteActivity")
      .lean();

    const chronologicalFileEvents = events
      .filter((event) => FILE_EVENT_TYPES.includes(String(event?.event_type || "")))
      .slice()
      .sort((a, b) => new Date(a?.ts || 0).getTime() - new Date(b?.ts || 0).getTime());

    const activeFiles = new Map();
    for (const event of chronologicalFileEvents) {
      const fileKey =
        event?.file_action?.path_hash ||
        `${event?.file_action?.name || "unknown"}:${event?.process?.name || ""}`;
      if (!fileKey) continue;

      const descriptor = {
        fileName: event?.file_action?.name || "unknown",
        extension: event?.file_action?.ext || "unknown",
        directoryClass: event?.file_action?.directory_class || "workspace",
        processName: event?.process?.name || "unknown",
        lastSeenAt: event?.ts || null,
        sensitive: Boolean(event?.file_action?.sensitive_match),
        suspicious: Boolean(event?.file_action?.suspicious_activity),
        matchedKeyword: event?.file_action?.matched_keyword || "",
        sizeBucket: event?.file_action?.size_bucket || "",
      };

      if (event?.event_type === "file_closed") {
        activeFiles.delete(fileKey);
        continue;
      }
      activeFiles.set(fileKey, descriptor);
    }

    const fileActivity = {
      current: Array.from(activeFiles.values())
        .sort((a, b) => new Date(b.lastSeenAt || 0).getTime() - new Date(a.lastSeenAt || 0).getTime())
        .slice(0, 6),
      timeline: chronologicalFileEvents
        .slice()
        .sort((a, b) => new Date(b?.ts || 0).getTime() - new Date(a?.ts || 0).getTime())
        .slice(0, 12)
        .map((event) => ({
          at: event?.ts || null,
          operation: event?.file_action?.op || event?.event_type?.replace("file_", "") || "opened",
          fileName: event?.file_action?.name || "unknown",
          extension: event?.file_action?.ext || "unknown",
          directoryClass: event?.file_action?.directory_class || "workspace",
          processName: event?.process?.name || "unknown",
          sensitive: Boolean(event?.file_action?.sensitive_match),
          suspicious: Boolean(event?.file_action?.suspicious_activity),
          matchedKeyword: event?.file_action?.matched_keyword || "",
        })),
      alerts: chronologicalFileEvents
        .filter((event) => event?.file_action?.sensitive_match || event?.file_action?.suspicious_activity)
        .slice()
        .sort((a, b) => new Date(b?.ts || 0).getTime() - new Date(a?.ts || 0).getTime())
        .slice(0, 6)
        .map((event) => ({
          at: event?.ts || null,
          title: event?.file_action?.sensitive_match
            ? "Sensitive file activity"
            : "Suspicious file activity",
          detail: `${event?.file_action?.op || event?.event_type?.replace("file_", "") || "opened"} ${event?.file_action?.name || "unknown"}`,
          matchedKeyword: event?.file_action?.matched_keyword || "",
          suspicious: Boolean(event?.file_action?.suspicious_activity),
          sensitive: Boolean(event?.file_action?.sensitive_match),
        })),
    };

    const terminalEvents = events
      .filter((event) => TERMINAL_EVENT_TYPES.includes(String(event?.event_type || "")))
      .slice()
      .sort((a, b) => new Date(b?.ts || 0).getTime() - new Date(a?.ts || 0).getTime());

    const latestTerminalEvent = terminalEvents[0] || null;
    const terminalActivity = {
      isCurrentlyOpen:
        Boolean(latestTerminalEvent) &&
        latestTerminalEvent?.process?.lifecycle_event !== "process_stop" &&
        Date.now() - new Date(latestTerminalEvent?.ts || 0).getTime() < 2 * 60 * 1000,
      lastSeenAt: latestTerminalEvent?.ts || null,
      commands: terminalEvents
        .filter((event) => event?.process?.command_preview)
        .slice(0, 10)
        .map((event) => ({
          at: event?.ts || null,
          processName: event?.process?.name || "terminal",
          commandPreview: event?.process?.command_preview || "",
          commandRisk: event?.process?.command_risk || event?.severity || "medium",
          blocked: Boolean(event?.process?.command_blocked),
          matchedRules: Array.isArray(event?.process?.matched_rules) ? event.process.matched_rules : [],
          lifecycleEvent: event?.process?.lifecycle_event || event?.event_type || "",
        })),
      blocked: terminalEvents
        .filter((event) => Boolean(event?.process?.command_blocked))
        .slice(0, 6)
        .map((event) => ({
          at: event?.ts || null,
          processName: event?.process?.name || "terminal",
          commandPreview: event?.process?.command_preview || "",
          matchedRules: Array.isArray(event?.process?.matched_rules) ? event.process.matched_rules : [],
        })),
    };

    const clipboardHistory = clipboardDocs
      .map((doc) => ({
        at: doc?.timestamp || null,
        sessionId: doc?.sessionId || "",
        copyPasteCount: Number(doc?.behavior?.copyPasteActivity || 0),
        ...(doc?.behavior?.clipboardMetadata || {}),
      }))
      .filter((item) => item?.hash || item?.redacted_preview || item?.classification)
      .slice(0, 12);

    const clipboardActivity = {
      latest: clipboardHistory[0] || null,
      history: clipboardHistory.slice(0, 6),
    };

    const summary = {
      total: events.length,
      encryptedFiles:
        events.filter((e) => e.event_type === "file_encrypted").length,
      blockedAttempts:
        events.filter(
          (e) =>
            e.event_type === "security_lock_state_changed" &&
            String(e?.rule_signals?.[0]?.details?.state || e?.window_title || "").includes(
              "LOCKED"
            )
        ).length,
      terminalEvents: terminalEvents.length,
      usbEvents: events.filter((e) => e.event_type === "usb_activity").length,
      fileEvents: chronologicalFileEvents.length,
      sensitiveFileEvents: chronologicalFileEvents.filter((e) => e?.file_action?.sensitive_match).length,
      blockedTerminalCommands: terminalActivity.blocked.length,
      clipboardEvents: clipboardHistory.length,
      policyState:
        events.find((e) => e.event_type === "security_lock_state_changed")
          ?.rule_signals?.[0]?.details?.state || "UNKNOWN",
      lastUnlockTimestamp:
        events.find(
          (e) =>
            e.event_type === "security_lock_state_changed" &&
            e?.rule_signals?.[0]?.details?.state === "UNLOCKED"
        )?.ts || null,
    };

    res.json({
      success: true,
      events,
      fileActivity,
      terminalActivity,
      clipboardActivity,
      summary,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch employee security events",
    });
  }
});

// Update employee settings
router.put("/:employeeId/settings", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const updates = req.body;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;

    // Validate updates
    const allowedUpdates = [
      "monitoringSettings",
      "workSchedule",
      "status",
      "riskLevel",
      "preferences",
    ];

    const updateData = {};
    Object.keys(updates).forEach((key) => {
      if (allowedUpdates.includes(key)) {
        updateData[key] = updates[key];
      }
    });

    const employee = await Employee.findOneAndUpdate(
      {
        employeeId,
        ...buildWorkspaceMatch(req.allowedWorkspaceIds),
      },
      { $set: updateData },
      { new: true }
    ).select("-password");

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }
    res.json({
      success: true,
      employee,
      message: "Employee settings updated successfully",
    });
  } catch (error) {
    console.error("Update employee settings error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to update employee settings",
      error: error.message,
    });
  }
});

// Get employee alerts
router.get("/:employeeId/alerts", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { limit = 20, status = "", severity = "" } = req.query;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const allowedEmployee = await ensureEmployeeWorkspaceAccess(
      Employee,
      employeeId,
      req.allowedWorkspaceIds,
    );
    if (!allowedEmployee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const filters = { employeeId, workspaceId: allowedEmployee.workspaceId };

    if (status) {
      filters.status = status;
    }

    if (severity) {
      filters.severity = severity;
    }

    const alerts = await SystemAlert.find(filters)
      .sort({ detectedAt: -1 })
      .limit(parseInt(limit));
    res.json({
      success: true,
      alerts,
      total: alerts.length,
    });
  } catch (error) {
    console.error("Get employee alerts error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get employee alerts",
      error: error.message,
    });
  }
});

// Block employee access
router.post("/:employeeId/block", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { reason = "Security concern", duration = null } = req.body;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;
    const Session = dataSyncService.employeeModels.Session;

    // Update employee status
    const employee = await Employee.findOneAndUpdate(
      {
        employeeId,
        ...buildWorkspaceMatch(req.allowedWorkspaceIds),
      },
      {
        status: "blocked",
        blockedAt: new Date(),
        blockedReason: reason,
        blockedBy: req.admin.username,
      },
      { new: true }
    );

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    // End all active sessions
    await Session.updateMany(
      { employeeId, status: "active" },
      {
        status: "terminated",
        endTime: new Date(),
        endReason: `Blocked: ${reason}`,
      }
    );

    // Create alert for the block action
    await SystemAlert.create({
      alertId: `block-${employeeId}-${Date.now()}`,
      severity: "high",
      category: "admin-action",
      employeeId,
      employeeName: employee.name,
      title: "Employee Access Blocked",
      description: `Employee ${employee.name} has been blocked. Reason: ${reason}`,
      triggerData: { reason, blockedBy: req.admin.username },
      detectedAt: new Date(),
      status: "new",
    });
    res.json({
      success: true,
      message: "Employee access blocked successfully",
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        status: employee.status,
        blockedAt: employee.blockedAt,
        blockedReason: employee.blockedReason,
      },
    });
  } catch (error) {
    console.error("Block employee error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to block employee access",
      error: error.message,
    });
  }
});

// Unblock employee access
router.post("/:employeeId/unblock", adminAuthMiddleware, async (req, res) => {
  try {
    const { employeeId } = req.params;

    await waitForDataSync();
    const Employee = dataSyncService.employeeModels.Employee;

    const employee = await Employee.findOneAndUpdate(
      {
        employeeId,
        ...buildWorkspaceMatch(req.allowedWorkspaceIds),
      },
      {
        status: "active",
        $unset: {
          blockedAt: 1,
          blockedReason: 1,
          blockedBy: 1,
        },
        unblockedAt: new Date(),
        unblockedBy: req.admin.username,
      },
      { new: true }
    );

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }
    res.json({
      success: true,
      message: "Employee access restored successfully",
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        status: employee.status,
      },
    });
  } catch (error) {
    console.error("Unblock employee error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to unblock employee access",
      error: error.message,
    });
  }
});

export default router;
