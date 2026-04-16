import AIGuardConfig from "../models/AIGuardConfig.js";
import GuardModeEvent from "../models/GuardModeEvent.js";

const DEFAULT_CONFIG = Object.freeze({
  officeHoursStart: "09:00",
  officeHoursEnd: "19:00",
  officeWorkDays: [1, 2, 3, 4, 5],
  manualOverride: false,
  manualOverrideActive: false,
  isCurrentlyActive: false,
  managerEmail: process.env.IT_ADMIN_EMAIL || process.env.HR_EMAIL || "",
  sustainedBreachDurationMs: 90000,
});

const parseClockMinutes = (value, fallback) => {
  const source = String(value || fallback || "00:00").trim();
  const [hoursText, minutesText] = source.split(":");
  const hours = Number(hoursText);
  const minutes = Number(minutesText);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) {
    return parseClockMinutes(fallback || DEFAULT_CONFIG.officeHoursStart);
  }
  return Math.max(0, Math.min(23, hours)) * 60 + Math.max(0, Math.min(59, minutes));
};

export function computeScheduledGuardModeActive(config, now = new Date()) {
  const workDays = Array.isArray(config?.officeWorkDays) && config.officeWorkDays.length
    ? config.officeWorkDays.map((day) => Number(day)).filter((day) => Number.isInteger(day))
    : DEFAULT_CONFIG.officeWorkDays;
  const currentDay = now.getDay();
  if (!workDays.includes(currentDay)) {
    return true;
  }

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = parseClockMinutes(config?.officeHoursStart, DEFAULT_CONFIG.officeHoursStart);
  const endMinutes = parseClockMinutes(config?.officeHoursEnd, DEFAULT_CONFIG.officeHoursEnd);

  if (startMinutes === endMinutes) {
    return false;
  }

  if (startMinutes < endMinutes) {
    return currentMinutes < startMinutes || currentMinutes >= endMinutes;
  }

  return currentMinutes >= endMinutes && currentMinutes < startMinutes;
}

export function computeGuardModeActive(config, now = new Date()) {
  if (config?.manualOverride) {
    return Boolean(config?.manualOverrideActive);
  }
  return computeScheduledGuardModeActive(config, now);
}

class GuardModeService {
  async ensureConfig() {
    const base = { ...DEFAULT_CONFIG, updatedAt: new Date() };
    const config = await AIGuardConfig.findOneAndUpdate(
      {},
      { $setOnInsert: base },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();

    const isCurrentlyActive = computeGuardModeActive(config);
    if (config.isCurrentlyActive !== isCurrentlyActive) {
      const updated = await AIGuardConfig.findOneAndUpdate(
        { _id: config._id },
        { $set: { isCurrentlyActive, updatedAt: new Date() } },
        { new: true },
      ).lean();
      return updated;
    }

    return config;
  }

  async getConfig() {
    return this.ensureConfig();
  }

  async updateConfig(payload = {}) {
    const current = await this.ensureConfig();
    const next = {
      officeHoursStart: String(payload.officeHoursStart || current.officeHoursStart || DEFAULT_CONFIG.officeHoursStart),
      officeHoursEnd: String(payload.officeHoursEnd || current.officeHoursEnd || DEFAULT_CONFIG.officeHoursEnd),
      officeWorkDays: Array.isArray(payload.officeWorkDays)
        ? payload.officeWorkDays.map((day) => Number(day)).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
        : current.officeWorkDays,
      managerEmail: String(payload.managerEmail || current.managerEmail || "").trim(),
      sustainedBreachDurationMs: Math.max(90000, Math.min(120000, Number(payload.sustainedBreachDurationMs || current.sustainedBreachDurationMs || DEFAULT_CONFIG.sustainedBreachDurationMs))),
    };

    const isCurrentlyActive = computeGuardModeActive({ ...current, ...next });
    return AIGuardConfig.findOneAndUpdate(
      { _id: current._id },
      {
        $set: {
          ...next,
          isCurrentlyActive,
          updatedAt: new Date(),
        },
      },
      { new: true },
    ).lean();
  }

  async setManualOverride(activate) {
    const current = await this.ensureConfig();
    return AIGuardConfig.findOneAndUpdate(
      { _id: current._id },
      {
        $set: {
          manualOverride: true,
          manualOverrideActive: Boolean(activate),
          isCurrentlyActive: Boolean(activate),
          updatedAt: new Date(),
        },
      },
      { new: true },
    ).lean();
  }

  async refreshScheduledState(now = new Date()) {
    const current = await this.ensureConfig();
    if (current.manualOverride) {
      return { config: current, changed: false, isActive: Boolean(current.isCurrentlyActive) };
    }

    const nextActive = computeGuardModeActive(current, now);
    if (Boolean(current.isCurrentlyActive) === nextActive) {
      return { config: current, changed: false, isActive: nextActive };
    }

    const updated = await AIGuardConfig.findOneAndUpdate(
      { _id: current._id },
      {
        $set: {
          isCurrentlyActive: nextActive,
          updatedAt: new Date(),
        },
      },
      { new: true },
    ).lean();

    return { config: updated, changed: true, isActive: nextActive };
  }

  async listRecentEvents(limit = 10) {
    return GuardModeEvent.find({})
      .sort({ timestamp: -1, _id: -1 })
      .limit(limit)
      .lean();
  }

  async createEvent(payload = {}) {
    return GuardModeEvent.create({
      employeeId: payload.employeeId || "",
      employeeName: payload.employeeName || "",
      eventType: payload.eventType,
      itsScoreAtEvent: Number(payload.itsScoreAtEvent || 0),
      sessionId: payload.sessionId || "",
      timestamp: payload.timestamp ? new Date(payload.timestamp) : new Date(),
      emailSent: Boolean(payload.emailSent),
      shutdownTriggered: Boolean(payload.shutdownTriggered),
      geminiScreenLabel: payload.geminiScreenLabel || "",
      groqSummary: payload.groqSummary || "",
    });
  }
}

export const guardModeService = new GuardModeService();
export default guardModeService;
