import axios from "axios";
import mongoose from "mongoose";
import ITSScore from "../models/ITSScore.js";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";
const CACHE_TTL_MS = 10 * 60 * 1000;
let dashboardCache = { data: null, expiresAt: 0 };

async function assembleEmployeeData(employeeId = null) {
  const db = mongoose.connection.db;
  const employeeQuery = employeeId ? { employeeId } : {};
  const employees = await db.collection("employees").find(employeeQuery).project({ employeeId: 1, name: 1, itsScore: 1 }).toArray();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const ids = employees.map((item) => item.employeeId);
  const scores = await ITSScore.find({ employeeId: { $in: ids }, timestamp: { $gte: since } }).sort({ timestamp: 1 }).lean();
  const byEmployee = new Map();
  scores.forEach((score) => {
    const key = score.employeeId;
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key).push({
      timestamp: new Date(score.timestamp).toISOString(),
      itsScore: Number(score.itsScoreFinal ?? score.its_score ?? 0),
    });
  });
  return employees.map((employee) => ({
    employeeId: employee.employeeId,
    employeeName: employee.name,
    currentScore: Number(employee?.itsScore?.current || 0),
    historicalScores: byEmployee.get(employee.employeeId) || [],
  }));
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
