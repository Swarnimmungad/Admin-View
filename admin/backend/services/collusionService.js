import axios from "axios";
import BehavioralGraph from "../models/BehavioralGraph.js";
import ITSScore from "../models/ITSScore.js";
import DataSyncService from "./DataSync.js";

const dataSyncService = new DataSyncService();
const DEFAULT_WINDOW_MINUTES = Number(process.env.COLLUSION_WINDOW_MINUTES || 5);
const ML_BASE_URL = process.env.ML_SERVICE_URL || "http://localhost:8000";

function numericValue(source = {}, aliases = [], fallback = 0) {
  for (const alias of aliases) {
    const value = source?.[alias];
    if (typeof value === "number") return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return fallback;
}

function booleanValue(source = {}, aliases = [], fallback = false) {
  for (const alias of aliases) {
    const value = source?.[alias];
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value > 0;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "1", "yes", "y"].includes(normalized)) return true;
      if (["false", "0", "no", "n"].includes(normalized)) return false;
    }
  }
  return fallback;
}

function buildFeatureSnapshot(scoreDoc = {}, sessionDoc = {}) {
  const features = scoreDoc?.features || {};
  return {
    timestamp: scoreDoc?.timestamp || new Date().toISOString(),
    clipboardCopyCount: numericValue(features, ["clipboardCopyCount", "clipboard_copy_count", "clipboardCopies"], 0),
    usbInsertionEvents: numericValue(features, ["usbInsertionEvents", "usb_insertion_events", "usbInsertCount", "usb_insertions"], 0),
    applicationSwitchFreq: numericValue(features, ["applicationSwitchFreq", "application_switch_freq", "app_switch_frequency", "applicationSwitchesPerHour"], 0),
    terminalOpenFlag: booleanValue(features, ["terminalOpenFlag", "terminal_open_flag", "terminalFlag"], false),
    keystrokesPerMinute: numericValue(features, ["keystrokesPerMinute", "keystrokes_per_minute", "typingSpeed"], 0),
    fileCopyCount: numericValue(features, ["fileCopyCount", "file_copy_count", "fileCopies"], 0),
    afterHoursFlag: booleanValue(features, ["afterHoursFlag", "after_hours_flag"], booleanValue(sessionDoc, ["afterHoursFlag"], false)),
    idleTimeRatio: numericValue(features, ["idleTimeRatio", "idle_time_ratio"], 0),
  };
}

async function ensureEmployeeModels() {
  await dataSyncService.setupEmployeeDBConnection();
  return dataSyncService.employeeModels;
}

async function getRecentActiveEmployees(windowMinutes) {
  const models = await ensureEmployeeModels();
  const Session = models.Session;
  const Employee = models.Employee;
  if (!Session || !Employee) return [];

  const windowStart = new Date(Date.now() - windowMinutes * 60 * 1000);
  const sessions = await Session.find({
    status: "active",
    $or: [{ lastHeartbeat: { $gte: windowStart } }, { startTime: { $gte: windowStart } }],
  })
    .sort({ lastHeartbeat: -1, startTime: -1, createdAt: -1 })
    .lean();

  const latestByEmployee = new Map();
  for (const session of sessions) {
    if (!session?.employeeId || latestByEmployee.has(session.employeeId)) continue;
    latestByEmployee.set(session.employeeId, session);
  }

  const employeeIds = [...latestByEmployee.keys()];
  if (!employeeIds.length) return [];

  const employees = await Employee.find({ employeeId: { $in: employeeIds } })
    .select("employeeId name")
    .lean();
  const employeeById = new Map(employees.map((employee) => [employee.employeeId, employee]));

  return employeeIds.map((employeeId) => ({
    employeeId,
    employeeName: employeeById.get(employeeId)?.name || employeeId,
    session: latestByEmployee.get(employeeId),
  }));
}

async function buildEmployeePayload(activeEmployee, windowStart) {
  const baseQuery = {
    employeeId: activeEmployee.employeeId,
    timestamp: { $gte: windowStart },
  };

  const sessionQuery = activeEmployee.session?.sessionId
    ? { ...baseQuery, sessionId: activeEmployee.session.sessionId }
    : baseQuery;

  let recentScores = await ITSScore.find(sessionQuery)
    .sort({ timestamp: 1, createdAt: 1 })
    .lean();

  if (!recentScores.length) {
    recentScores = await ITSScore.find(baseQuery).sort({ timestamp: 1, createdAt: 1 }).lean();
  }

  const latestScore = recentScores[recentScores.length - 1] || null;
  const currentItsScore = Number(
    latestScore?.itsScoreFinal ?? latestScore?.its_score ?? 0,
  );

  return {
    employeeId: activeEmployee.employeeId,
    employeeName: activeEmployee.employeeName,
    sessionId: activeEmployee.session?.sessionId || latestScore?.sessionId || "",
    currentItsScore,
    recentFeatures: recentScores.map((score) => buildFeatureSnapshot(score, activeEmployee.session)),
    recentItsScores: recentScores.map((score) => ({
      timestamp: score.timestamp,
      itsScore: Number(score?.itsScoreFinal ?? score?.its_score ?? 0),
    })),
  };
}

export async function runCollusionAnalysis({ windowMinutes = DEFAULT_WINDOW_MINUTES } = {}) {
  const activeEmployees = await getRecentActiveEmployees(windowMinutes);
  if (activeEmployees.length < 2) {
    return { skipped: true, reason: "fewer than 2 active employees" };
  }

  const windowStart = new Date(Date.now() - windowMinutes * 60 * 1000);
  const employeePayloads = await Promise.all(
    activeEmployees.map((activeEmployee) => buildEmployeePayload(activeEmployee, windowStart)),
  );

  const analyzableEmployees = employeePayloads.filter(
    (employee) => (employee.recentItsScores || []).length > 0,
  );
  if (analyzableEmployees.length < 2) {
    return { skipped: true, reason: "insufficient score history" };
  }

  const response = await axios.post(
    `${ML_BASE_URL.replace(/\/$/, "")}/collusion/analyze`,
    {
      employees: analyzableEmployees,
      windowMinutes,
    },
    {
      timeout: Number(process.env.COLLUSION_ANALYSIS_TIMEOUT_MS || 15000),
      validateStatus: () => true,
    },
  );

  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Collusion analysis failed (${response.status})`);
  }

  const graph = response.data || {};
  const snapshot = await BehavioralGraph.findOneAndUpdate(
    { snapshotId: graph.snapshotId },
    {
      $set: {
        snapshotId: graph.snapshotId,
        timestamp: graph.timestamp ? new Date(graph.timestamp) : new Date(),
        windowMinutes: Number(graph.windowMinutes || windowMinutes),
        nodes: graph.nodes || [],
        edges: graph.edges || [],
        collusionGroups: graph.collusionGroups || [],
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();

  const candidates = (snapshot?.collusionGroups || []).filter(
    (group) => Number(group?.groupCollusionScore || 0) >= 0.65,
  );

  return {
    skipped: false,
    snapshot,
    candidates,
  };
}

export default {
  runCollusionAnalysis,
};

