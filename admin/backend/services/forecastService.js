import axios from "axios";
import mongoose from "mongoose";
import ITSScore from "../models/ITSScore.js";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";
const CACHE_TTL_MS = 10 * 60 * 1000;
let dashboardCache = { data: null, expiresAt: 0 };

function normalizeScoreValue(score = {}) {
  return Number(score?.itsScoreFinal ?? score?.its_score ?? 0);
}

async function assembleEmployeeData(employeeId = null) {
  const db = mongoose.connection.db;
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const fallbackSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const employeeQuery = employeeId ? { employeeId } : {};
  const employees = await db
    .collection("employees")
    .find(employeeQuery)
    .project({ employeeId: 1, name: 1, itsScore: 1 })
    .toArray()
    .catch(() => []);

  const employeeMap = new Map(
    employees
      .filter((item) => item?.employeeId)
      .map((item) => [item.employeeId, item]),
  );

  let ids = [...employeeMap.keys()];

  // Forecasts should still work even when the admin-side employee directory
  // has not been synced yet. Fall back to employee IDs found in recent ITS data.
  if (!ids.length) {
    const fallbackIds = await ITSScore.distinct("employeeId", {
      ...(employeeId ? { employeeId } : {}),
      timestamp: { $gte: since },
    });
    ids = fallbackIds.filter(Boolean);
  }

  if (!ids.length) {
    const fallbackIds = await ITSScore.distinct("employeeId", {
      ...(employeeId ? { employeeId } : {}),
      timestamp: { $gte: fallbackSince },
    });
    ids = fallbackIds.filter(Boolean);
  }

  if (!ids.length) {
    const fallbackIds = await ITSScore.distinct("employeeId", {
      ...(employeeId ? { employeeId } : {}),
    });
    ids = fallbackIds.filter(Boolean);
  }

  if (!ids.length) {
    return [];
  }

  let scores = await ITSScore.find({
    employeeId: { $in: ids },
    timestamp: { $gte: since },
  })
    .sort({ timestamp: 1 })
    .lean();

  if (!scores.length) {
    scores = await ITSScore.find({
      employeeId: { $in: ids },
      timestamp: { $gte: fallbackSince },
    })
      .sort({ timestamp: 1 })
      .lean();
  }

  if (!scores.length) {
    scores = await ITSScore.find({
      employeeId: { $in: ids },
    })
      .sort({ timestamp: 1 })
      .lean();
  }

  const byEmployee = new Map();
  const latestByEmployee = new Map();
  scores.forEach((score) => {
    const key = score.employeeId;
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key).push({
      timestamp: new Date(score.timestamp).toISOString(),
      itsScore: normalizeScoreValue(score),
    });
    latestByEmployee.set(key, score);
  });

  return ids.map((id) => {
    const employee = employeeMap.get(id);
    const latestScore = latestByEmployee.get(id);
    return {
      employeeId: id,
      employeeName: employee?.name || id,
      currentScore:
        Number(employee?.itsScore?.current) ||
        normalizeScoreValue(latestScore),
      historicalScores: byEmployee.get(id) || [],
    };
  });
}

export async function getForecastDashboard(forceFresh = false) {
  if (!forceFresh && dashboardCache.data && dashboardCache.expiresAt > Date.now()) {
    return dashboardCache.data;
  }
  const employeeData = await assembleEmployeeData();
  const response = await axios.post(`${ML_BASE_URL}/forecast/all-employees`, { employeeData }, { timeout: 15000 });
  dashboardCache = { data: response.data, expiresAt: Date.now() + CACHE_TTL_MS };
  return response.data;
}

export async function getForecastForEmployee(employeeId) {
  const [employee] = await assembleEmployeeData(employeeId);
  if (!employee) return null;
  const response = await axios.post(`${ML_BASE_URL}/forecast/employee`, employee, { timeout: 10000 });
  return { ...response.data, employeeName: employee.employeeName, currentScore: employee.currentScore, historicalScores: employee.historicalScores };
}
