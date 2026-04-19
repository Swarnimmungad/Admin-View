import axios from "axios";
import mongoose from "mongoose";
import DataSyncService from "./DataSync.js";
import ITSScore from "../models/ITSScore.js";
import AuditLog from "../models/AuditLog.js";
import CollusionAlert from "../models/CollusionAlert.js";
import GuardModeEvent from "../models/GuardModeEvent.js";
import GeneratedReport from "../models/GeneratedReport.js";
import AIGuardConfig from "../models/AIGuardConfig.js";
import { getForecastDashboard } from "./forecastService.js";
import { getGroqHealthSnapshot } from "./providerHealth.js";

const dataSyncService = new DataSyncService();
const ML_BASE_URL = process.env.ML_MODEL_URL || process.env.ML_SERVICE_URL || "http://localhost:8000";
const ACTIVE_WINDOW_MS = 10 * 60 * 1000;
const EVENT_WINDOW_MS = 2 * 60 * 60 * 1000;
const COUNTERMEASURE_WINDOW_MS = 30 * 60 * 1000;
const TODAY_START = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

function ensureNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function getHeadPoseBoostTotal(value) {
  if (value && typeof value === "object") {
    return ensureNumber(value.total);
  }
  return ensureNumber(value);
}

function getOrganisationThreatLevel(summary) {
  if (summary.criticalCount >= 1) return "CRITICAL";
  if (summary.highCount >= 1) return "HIGH";
  if (summary.elevatedCount >= 2) return "ELEVATED";
  return "NORMAL";
}

function getPhoneRiskLabel(log = {}, score = {}) {
  const raw = String(log?.riskLabel || "").toUpperCase();
  if (raw.includes("EXFIL")) return "PHONE_EXFIL_RISK";
  if (raw && raw !== "CLEAR") return "PHONE_PRESENT";
  if (ensureNumber(score.phoneBoost) > 0) return "PHONE_PRESENT";
  return "CLEAR";
}

function getDescriptionForEventType(eventType) {
  const mapping = {
    BREACH_DETECTED: "ITS Score breached threshold",
    PHONE_EXFIL_RISK: "Phone exfiltration risk detected",
    PHONE_PRESENT: "Phone detected at workstation",
    COLLUSION_DETECTED: "Coordinated threat pattern flagged",
    DNA_MISMATCH: "Typing pattern mismatch — possible credential theft",
    BROWSER_EXFIL_HIGH: "Active upload to personal cloud storage",
    PC_TURNED_ON_OFF_HOURS: "PC activated outside office hours",
    SUSTAINED_ITS_BREACH: "Sustained threat — automatic shutdown triggered",
    GUARD_MODE_ACTIVATED: "AI Guard Mode automatically activated",
    GUARD_MODE_DEACTIVATED: "AI Guard Mode deactivated",
  };
  return mapping[eventType] || eventType;
}

function severityForAudit(entry = {}) {
  const score = ensureNumber(entry?.payload?.triggerScore ?? entry?.triggerScore);
  if (score >= 0.85) return "CRITICAL";
  if (score >= 0.7) return "HIGH";
  return "LOW";
}

function normalizeAuditEvent(entry = {}) {
  const eventType = ensureNumber(entry?.payload?.triggerScore ?? entry?.triggerScore) >= 0.7
    ? "BREACH_DETECTED"
    : String(entry?.action || entry?.type || "AUDIT_EVENT").toUpperCase();
  return {
    eventId: String(entry?._id || entry?.id || `${eventType}-${entry?.at || Date.now()}`),
    timestamp: entry?.at || entry?.timestamp || entry?.createdAt || new Date(),
    employeeId: entry?.payload?.employeeId || entry?.employeeId || "",
    employeeName:
      entry?.payload?.employeeName ||
      entry?.payload?.employeeId ||
      entry?.employeeName ||
      entry?.employeeId ||
      "System",
    eventType,
    severity: severityForAudit(entry),
    description: getDescriptionForEventType(eventType),
    itsScore: ensureNumber(entry?.payload?.triggerScore ?? entry?.triggerScore),
  };
}

function normalizeCollusionEvent(entry = {}) {
  const score = ensureNumber(entry?.groupCollusionScore);
  return {
    eventId: String(entry?._id || entry?.alertId || `collusion-${entry?.timestamp || Date.now()}`),
    timestamp: entry?.timestamp || new Date(),
    employeeId: (entry?.employeeIds || [])[0] || "",
    employeeName: (entry?.employeeNames || []).join(" & ") || "Unknown employees",
    eventType: "COLLUSION_DETECTED",
    severity: score >= 0.75 ? "HIGH" : score >= 0.6 ? "MEDIUM" : "LOW",
    description: getDescriptionForEventType("COLLUSION_DETECTED"),
    itsScore: score,
  };
}

function normalizeGuardModeEvent(entry = {}) {
  const eventType = String(entry?.eventType || "GUARD_MODE_EVENT");
  const severity =
    eventType === "SUSTAINED_ITS_BREACH"
      ? "CRITICAL"
      : eventType === "PC_TURNED_ON_OFF_HOURS"
        ? "MEDIUM"
        : eventType === "GUARD_MODE_ACTIVATED"
          ? "LOW"
          : "LOW";
  return {
    eventId: String(entry?._id || `${eventType}-${entry?.timestamp || Date.now()}`),
    timestamp: entry?.timestamp || new Date(),
    employeeId: entry?.employeeId || "",
    employeeName: entry?.employeeName || "Organisation",
    eventType,
    severity,
    description: getDescriptionForEventType(eventType),
    itsScore: ensureNumber(entry?.itsScoreAtEvent),
  };
}

function normalizePhoneEvent(entry = {}) {
  const eventType = String(entry?.riskLabel || "").toUpperCase().includes("EXFIL")
    ? "PHONE_EXFIL_RISK"
    : "PHONE_PRESENT";
  return {
    eventId: String(entry?._id || `${eventType}-${entry?.timestamp || Date.now()}`),
    timestamp: entry?.timestamp || new Date(),
    employeeId: entry?.employeeId || "",
    employeeName: entry?.employeeName || entry?.employeeId || "Unknown employee",
    eventType,
    severity: eventType === "PHONE_EXFIL_RISK" ? "HIGH" : "MEDIUM",
    description: getDescriptionForEventType(eventType),
    itsScore: ensureNumber(entry?.phoneBoost),
  };
}

async function ensureEmployeeModels() {
  await dataSyncService.setupEmployeeDBConnection();
  return dataSyncService.employeeModels;
}

async function getActiveSessionRecords() {
  const models = await ensureEmployeeModels();
  const Session = models.Session;
  const Employee = models.Employee;
  if (!Session || !Employee) {
    return { activeSessions: [], employeesById: new Map() };
  }

  const cutoff = new Date(Date.now() - ACTIVE_WINDOW_MS);
  const sessions = await Session.find({
    $or: [
      { endTime: null },
      { endTime: { $gt: cutoff } },
      { status: "active" },
      { lastHeartbeat: { $gte: cutoff } },
    ],
  })
    .sort({ lastHeartbeat: -1, updatedAt: -1, startTime: -1 })
    .lean();

  const latestByEmployee = new Map();
  for (const session of sessions) {
    if (!session?.employeeId || latestByEmployee.has(session.employeeId)) continue;
    latestByEmployee.set(session.employeeId, session);
  }

  const employeeIds = [...latestByEmployee.keys()];
  if (!employeeIds.length) {
    return { activeSessions: [], employeesById: new Map() };
  }

  const employees = await Employee.find({ employeeId: { $in: employeeIds } })
    .select("employeeId name position role department")
    .lean();

  return {
    activeSessions: employeeIds.map((employeeId) => latestByEmployee.get(employeeId)).filter(Boolean),
    employeesById: new Map(employees.map((employee) => [employee.employeeId, employee])),
  };
}

async function getLatestScores(employeeIds = []) {
  if (!employeeIds.length) return new Map();
  const rows = await ITSScore.aggregate([
    { $match: { employeeId: { $in: employeeIds } } },
    { $sort: { timestamp: -1, createdAt: -1 } },
    { $group: { _id: "$employeeId", doc: { $first: "$$ROOT" } } },
  ]);
  return new Map(rows.map((row) => [row._id, row.doc]));
}

async function getLatestPhoneLogs(employeeIds = []) {
  if (!employeeIds.length) return new Map();
  const rows = await mongoose.connection.db
    .collection("phoneDetectionLogs")
    .aggregate([
      { $match: { employeeId: { $in: employeeIds } } },
      { $sort: { timestamp: -1 } },
      { $group: { _id: "$employeeId", doc: { $first: "$$ROOT" } } },
    ])
    .toArray()
    .catch(() => []);
  return new Map(rows.map((row) => [row._id, row.doc]));
}

async function getRecentLockState(employeeIds = []) {
  if (!employeeIds.length) return new Set();
  const cutoff = new Date(Date.now() - 5 * 60 * 1000);
  const audits = await AuditLog.find({
    at: { $gte: cutoff },
    "payload.employeeId": { $in: employeeIds },
    $or: [
      { action: /lock/i },
      { "payload.workflowsFired": { $elemMatch: { $regex: /lock/i } } },
    ],
  })
    .select("payload.employeeId")
    .lean();
  return new Set(audits.map((entry) => entry?.payload?.employeeId).filter(Boolean));
}

export async function getWarRoomOrgThreatLevel() {
  const { activeSessions } = await getActiveSessionRecords();
  const employeeIds = activeSessions.map((session) => session.employeeId).filter(Boolean);
  const scoresByEmployee = await getLatestScores(employeeIds);
  const values = employeeIds
    .map((employeeId) => ensureNumber(scoresByEmployee.get(employeeId)?.itsScoreFinal ?? scoresByEmployee.get(employeeId)?.its_score))
    .filter((value) => Number.isFinite(value));

  const summary = {
    criticalCount: values.filter((value) => value >= 0.85).length,
    highCount: values.filter((value) => value >= 0.7).length,
    elevatedCount: values.filter((value) => value >= 0.45 && value < 0.7).length,
    normalCount: values.filter((value) => value < 0.45).length,
    averageItsScore: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    maxItsScore: values.length ? Math.max(...values) : 0,
  };

  return {
    organisationThreatLevel: getOrganisationThreatLevel(summary),
    ...summary,
    timestamp: new Date(),
  };
}

async function getEmployeesSnapshot() {
  const [{ activeSessions, employeesById }, guardConfig] = await Promise.all([
    getActiveSessionRecords(),
    AIGuardConfig.findOne({}).lean(),
  ]);
  const employeeIds = activeSessions.map((session) => session.employeeId).filter(Boolean);
  const [scoresByEmployee, phoneByEmployee, lockedEmployees] = await Promise.all([
    getLatestScores(employeeIds),
    getLatestPhoneLogs(employeeIds),
    getRecentLockState(employeeIds),
  ]);

  return activeSessions.map((session) => {
    const profile = employeesById.get(session.employeeId) || {};
    const latestScore = scoresByEmployee.get(session.employeeId) || {};
    const latestPhone = phoneByEmployee.get(session.employeeId) || {};
    const headPoseBoost = getHeadPoseBoostTotal(latestScore?.headPoseBoost);
    const sessionStart = session?.startTime || session?.createdAt || null;
    const isOffHours = Boolean(
      session?.afterHoursFlag ??
        latestScore?.features?.afterHoursFlag ??
        (guardConfig?.officeWorkDays && !guardConfig.officeWorkDays.includes(new Date(sessionStart || Date.now()).getDay())),
    );

    return {
      employeeId: session.employeeId,
      employeeName: profile?.name || session.employeeName || session.employeeId,
      role: profile?.position || profile?.role || "Analyst",
      department: profile?.department || "Unassigned",
      itsScoreFinal: ensureNumber(latestScore?.itsScoreFinal ?? latestScore?.its_score),
      itsScoreRaw: ensureNumber(latestScore?.itsScoreRaw),
      phoneBoost: ensureNumber(latestScore?.phoneBoost),
      headPoseBoost,
      collusionBoost: ensureNumber(latestScore?.collusionBoost),
      zeroDayBoost: ensureNumber(latestScore?.zeroDayBoost),
      dnaBoost: ensureNumber(latestScore?.dnaBoost),
      browserExfilBoost: ensureNumber(latestScore?.browserExfilBoost),
      sessionId: session?.sessionId || latestScore?.sessionId || "",
      sessionStart,
      isOffHours,
      isLocked: lockedEmployees.has(session.employeeId),
      phoneDetection: {
        riskLabel: getPhoneRiskLabel(latestPhone, latestScore),
      },
      headPose: {
        postureLabel: latestScore?.headPoseData?.postureLabel || "NEUTRAL",
        sustainedHeadDownSeconds: ensureNumber(latestScore?.headPoseData?.sustainedHeadDownSeconds),
      },
      dnaResult: {
        isMatch: latestScore?.dnaResult?.isMatch !== false,
        similarityScore: ensureNumber(latestScore?.dnaResult?.similarityScore, 1),
      },
      zeroDayResult: {
        isAnomaly: Boolean(latestScore?.zeroDayResult?.isAnomaly),
        anomalyScore: ensureNumber(latestScore?.zeroDayResult?.anomalyScore, 0),
      },
      browserExfil: {
        exfilRisk: latestScore?.browserExfilData?.exfilRisk || "CLEAR",
        detectedDomains: Array.isArray(latestScore?.browserExfilData?.detectedDomains)
          ? latestScore.browserExfilData.detectedDomains
          : [],
      },
    };
  });
}

async function getCountermeasuresSnapshot() {
  const since = new Date(Date.now() - COUNTERMEASURE_WINDOW_MS);
  const [auditEntries, activeCollusionGroups, guardModeActivations, guardConfig, threatsToday] =
    await Promise.all([
      AuditLog.find({ at: { $gte: since } }).select("action payload").lean(),
      CollusionAlert.countDocuments({ resolvedByAdmin: false }),
      GuardModeEvent.countDocuments({
        timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        eventType: "GUARD_MODE_ACTIVATED",
      }),
      AIGuardConfig.findOne({}).lean(),
      AuditLog.countDocuments({ at: { $gte: TODAY_START() } }),
    ]);

  const countWorkflows = (matcher) =>
    auditEntries.filter((entry) => {
      const workflows = Array.isArray(entry?.payload?.workflowsFired) ? entry.payload.workflowsFired : [];
      const action = String(entry?.action || "");
      return workflows.some((workflow) => matcher(String(workflow))) || matcher(action);
    }).length;

  return {
    locksTriggered: countWorkflows((value) => /lock/i.test(value)),
    shutdownsTriggered: countWorkflows((value) => /shutdown/i.test(value)),
    emailAlertsSent: countWorkflows((value) => /email/i.test(value)),
    activeCollusionGroups,
    guardModeActivations,
    guardModeActive: Boolean(guardConfig?.isCurrentlyActive),
    guardModeManual: Boolean(guardConfig?.manualOverrideActive),
    threatsToday,
  };
}

async function getEventStreamSnapshot() {
  const since = new Date(Date.now() - EVENT_WINDOW_MS);
  const [audits, collusionAlerts, guardEvents, phoneLogs] = await Promise.all([
    AuditLog.find({ at: { $gte: since } }).sort({ at: -1 }).limit(50).lean(),
    CollusionAlert.find({ timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(20).lean(),
    GuardModeEvent.find({ timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(20).lean(),
    mongoose.connection.db
      .collection("phoneDetectionLogs")
      .find({ timestamp: { $gte: since }, riskLabel: { $ne: "CLEAR" } })
      .sort({ timestamp: -1 })
      .limit(20)
      .toArray()
      .catch(() => []),
  ]);

  return [
    ...audits.map(normalizeAuditEvent),
    ...collusionAlerts.map(normalizeCollusionEvent),
    ...guardEvents.map(normalizeGuardModeEvent),
    ...phoneLogs.map(normalizePhoneEvent),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 50);
}

async function getForecastSnapshot() {
  try {
    const forecasts = await getForecastDashboard(false);
    const items = Array.isArray(forecasts) ? forecasts : [];
    const sorted = items
      .slice()
      .sort((a, b) => ensureNumber(b?.peakPredictedScore) - ensureNumber(a?.peakPredictedScore));
    const breaching = items.filter((item) => item?.willBreachThreshold);
    const averageForecast24h = items.length
      ? items.reduce((sum, item) => sum + ensureNumber(item?.peakPredictedScore), 0) / items.length
      : 0;

    return {
      items,
      employeesBreachingIn24h: breaching.length,
      highestRiskEmployee: sorted[0]
        ? {
            name: sorted[0].employeeName || sorted[0].employeeId,
            peakPredictedScore: ensureNumber(sorted[0].peakPredictedScore),
          }
        : null,
      averageForecast24h,
    };
  } catch {
    return {
      items: [],
      employeesBreachingIn24h: 0,
      highestRiskEmployee: null,
      averageForecast24h: 0,
    };
  }
}

async function getSystemHealthSnapshot(employeeCount) {
  const todayStart = TODAY_START();
  const guardConfig = await AIGuardConfig.findOne({}).lean();
  const [mlHealth, isolationStatus, totalSessionsToday, totalAlertsToday, totalScoresToday, totalReportsGenerated, phoneLogsRecent, dnaEnrolled] =
    await Promise.all([
      fetch(`${ML_BASE_URL.replace(/\/$/, "")}/health`, { method: "GET" }).then((res) => ({ ok: res.ok })).catch(() => ({ ok: false })),
      fetch(`${ML_BASE_URL.replace(/\/$/, "")}/isolation/status`, { method: "GET" })
        .then((res) => (res.ok ? res.json() : { modelExists: false, lastTrained: null }))
        .catch(() => ({ modelExists: false, lastTrained: null })),
      (async () => {
        const models = await ensureEmployeeModels();
        return models.Session.countDocuments({ startTime: { $gte: todayStart } });
      })(),
      AuditLog.countDocuments({ at: { $gte: todayStart } }),
      ITSScore.countDocuments({ timestamp: { $gte: todayStart } }),
      GeneratedReport.countDocuments({}),
      mongoose.connection.db
        .collection("phoneDetectionLogs")
        .countDocuments({ timestamp: { $gte: new Date(Date.now() - 5 * 60 * 1000) } })
        .catch(() => 0),
      ITSScore.countDocuments({ "dnaResult.profileReady": true }),
    ]);

  const { groqHealthy, lastGroqSuccessAt } = getGroqHealthSnapshot();
  const guardModeLabel = guardConfig?.isCurrentlyActive
    ? guardConfig?.manualOverrideActive
      ? "ACTIVE (Manual)"
      : "ACTIVE (Auto)"
    : "INACTIVE";

  return {
    mlServiceOnline: Boolean(mlHealth?.ok),
    isolationForestStatus: {
      modelExists: Boolean(isolationStatus?.modelExists),
      lastTrained: isolationStatus?.lastTrained || null,
    },
    randomForestOnline: Boolean(mlHealth?.ok),
    catBoostOnline: Boolean(mlHealth?.ok),
    dnaProfilesEnrolled: dnaEnrolled,
    geminiVision: {
      status: phoneLogsRecent > 0 ? "ONLINE" : "DEGRADED",
      lastSuccess: phoneLogsRecent > 0 ? new Date() : null,
    },
    groqLlm: {
      status: groqHealthy ? "ONLINE" : "DEGRADED",
      lastSuccess: lastGroqSuccessAt,
    },
    mongoDb: "CONNECTED",
    inngest: "ACTIVE",
    email: "CONNECTED",
    totalSessionsToday,
    totalAlertsToday,
    totalScoresToday,
    totalReportsGenerated,
    activeSessions: employeeCount,
    guardMode: {
      isCurrentlyActive: Boolean(guardConfig?.isCurrentlyActive),
      manualOverrideActive: Boolean(guardConfig?.manualOverrideActive),
      officeHoursStart: guardConfig?.officeHoursStart || "09:00",
      officeHoursEnd: guardConfig?.officeHoursEnd || "19:00",
      label: guardModeLabel,
    },
  };
}

export async function getWarRoomSnapshot() {
  const [employees, orgThreat, countermeasures, eventStream, forecast] = await Promise.all([
    getEmployeesSnapshot(),
    getWarRoomOrgThreatLevel(),
    getCountermeasuresSnapshot(),
    getEventStreamSnapshot(),
    getForecastSnapshot(),
  ]);
  const systemHealth = await getSystemHealthSnapshot(employees.length);

  return {
    snapshot: {
      generatedAt: new Date(),
      refreshIntervalSeconds: 15,
    },
    employees,
    orgThreat,
    countermeasures,
    eventStream,
    forecast,
    systemHealth,
  };
}

export default {
  getWarRoomSnapshot,
  getWarRoomOrgThreatLevel,
};
