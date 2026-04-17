import EmployeeVisibleParameter from "../models/EmployeeVisibleParameter.js";

export const DEFAULT_VISIBLE_PARAMETERS = [
  { key: "typingSpeed", label: "Typing Speed", group: "behavior", unit: "WPM" },
  { key: "sessionDuration", label: "Session Time", group: "session", unit: "min" },
  { key: "activityLevel", label: "Activity Level", group: "behavior", unit: "" },
  { key: "mouseSpeed", label: "Mouse Speed", group: "behavior", unit: "px/s" },
  { key: "keystrokes", label: "Keystrokes", group: "behavior", unit: "count" },
  { key: "appsUsed", label: "Apps Used", group: "system", unit: "count" },
  { key: "clickCount", label: "Clicks", group: "behavior", unit: "count" },
  { key: "scrollCount", label: "Scroll Events", group: "behavior", unit: "count" },
  { key: "copyPasteActivity", label: "Clipboard Events", group: "system", unit: "count" },
  { key: "activeWindowTitle", label: "Active Window", group: "system", unit: "" },
  { key: "avgDwellTimeMs", label: "Avg Dwell Time", group: "behavior", unit: "ms" },
  { key: "avgFlightTimeMs", label: "Avg Flight Time", group: "behavior", unit: "ms" },
  { key: "typingRhythmScore", label: "Typing Rhythm", group: "behavior", unit: "ms" },
  { key: "focusScore", label: "Focus Score", group: "behavior", unit: "%" },
  { key: "activeMs", label: "Active Time", group: "session", unit: "ms" },
  { key: "idleMs", label: "Idle Time", group: "session", unit: "ms" },
  { key: "blurCount", label: "Blur Events", group: "behavior", unit: "count" },
  { key: "focusCount", label: "Focus Events", group: "behavior", unit: "count" },
  { key: "fileUploadCount", label: "File Uploads", group: "file", unit: "count" },
  { key: "downloadCount", label: "Downloads", group: "file", unit: "count" },
  { key: "clipboardMetadata", label: "Clipboard Risk", group: "system", unit: "" },
  { key: "recentFileEvents", label: "Recent File Events", group: "file", unit: "" },
];

const PARAMETER_ALIASES = {
  activeTime: "activeMs",
  idleTime: "idleMs",
  blurEvents: "blurCount",
  focusEvents: "focusCount",
  fileUploads: "fileUploadCount",
  uploads: "fileUploadCount",
  clipboardRisk: "clipboardMetadata",
  recentFiles: "recentFileEvents",
  recentFileActivity: "recentFileEvents",
};

const DEFAULT_BY_KEY = new Map(
  DEFAULT_VISIBLE_PARAMETERS.map((item) => [item.key, item])
);

const normalizeParameterKey = (key) => {
  const raw = String(key || "").trim();
  return PARAMETER_ALIASES[raw] || raw;
};

const normalizeParameter = (item = {}) => {
  const key = normalizeParameterKey(item.key);
  const defaults = DEFAULT_BY_KEY.get(key);
  return {
    key,
    label: item.label || defaults?.label || key,
    group: item.group || defaults?.group || "behavior",
    unit: item.unit || defaults?.unit || "",
    enabled: item.enabled !== false,
  };
};

export async function getVisibleParameters(employeeId, role) {
  const query = {
    enabled: true,
    $or: [{ employeeId: null }, { employeeId }, { role }, { role: null }],
  };
  const found = await EmployeeVisibleParameter.find(query)
    .sort({ employeeId: -1, role: -1, createdAt: -1 })
    .lean();

  if (!found.length) {
    return DEFAULT_VISIBLE_PARAMETERS.map((p) =>
      normalizeParameter({ ...p, enabled: true })
    );
  }

  const uniqueByKey = new Map();
  for (const item of found) {
    if (!item?.key) continue;
    const normalized = normalizeParameter(item);
    if (!normalized.key) continue;
    if (!uniqueByKey.has(normalized.key)) {
      uniqueByKey.set(normalized.key, normalized);
    }
  }

  return Array.from(uniqueByKey.values()).map((p) => normalizeParameter(p));
}

export async function getVisibleParameterKeys(employeeId, role) {
  const params = await getVisibleParameters(employeeId, role);
  return params.filter((p) => p.enabled).map((p) => p.key);
}

export function filterBehaviorMetrics(incomingMetrics = {}, visibleKeys = []) {
  const allowed = new Set(visibleKeys || []);
  const filtered = {};
  Object.entries(incomingMetrics || {}).forEach(([key, value]) => {
    if (allowed.has(key)) {
      filtered[key] = value;
    }
  });
  return filtered;
}
