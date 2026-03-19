import ItsScoreHistory from "../models/ItsScoreHistory.js";
import EmployeeBaseline from "../models/EmployeeBaseline.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";

const clamp01 = (value) => Math.min(1, Math.max(0, Number(value || 0)));

export async function forecastEmployeeRisk(employeeId) {
  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const history = await ItsScoreHistory.find({
    employeeId,
    recordedAt: { $gte: cutoff },
  })
    .sort({ recordedAt: 1 })
    .lean();

  if (history.length < 5) return null;

  const scores = history.map((item) => Number(item.itsScore || 0));
  const n = scores.length;
  const xMean = (n - 1) / 2;
  const yMean = scores.reduce((sum, s) => sum + s, 0) / n;
  const numerator = scores.reduce(
    (sum, y, x) => sum + (x - xMean) * (y - yMean),
    0
  );
  const denominator = scores.reduce((sum, _, x) => sum + (x - xMean) ** 2, 0);
  const slope = denominator !== 0 ? numerator / denominator : 0;

  const threshold = getBreachThreshold();
  const latestScore = scores[scores.length - 1];
  const predictedIn10Periods = latestScore + slope * 10;
  const predictedPeakScore = clamp01(predictedIn10Periods);

  let estimatedTimeToBreachMinutes = null;
  if (slope > 0 && latestScore < threshold) {
    const periodsToBreach = (threshold - latestScore) / slope;
    if (Number.isFinite(periodsToBreach) && periodsToBreach > 0) {
      estimatedTimeToBreachMinutes = Math.round(periodsToBreach * 5);
    }
  }

  const probabilityOfBreach =
    slope > 0
      ? clamp01((latestScore / Math.max(0.0001, threshold)) * (1 + slope * 5))
      : latestScore > threshold * 0.85
      ? 0.3
      : 0.1;

  const allTriggers = history.flatMap((item) =>
    Array.isArray(item.triggers) ? item.triggers : []
  );
  const triggerFreq = allTriggers.reduce((acc, trigger) => {
    const key = String(trigger || "").trim();
    if (!key) return acc;
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const triggerPatterns = Object.entries(triggerFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([trigger]) => trigger);

  const baseline = await EmployeeBaseline.findOne({ employeeId }).lean();
  const baselineAdjustment = baseline?.baselineItsScore
    ? Math.abs(yMean - Number(baseline.baselineItsScore || 0))
    : 0;
  const forecastConfidence = clamp01(Math.min(1, n / 20) * (1 - Math.min(0.5, baselineAdjustment)));

  return {
    employeeId,
    currentAvgScore: Number(yMean.toFixed(4)),
    trendDirection: slope > 0.01 ? "rising" : slope < -0.01 ? "falling" : "stable",
    predictedPeakScore: Number(predictedPeakScore.toFixed(4)),
    probabilityOfBreach: Number(probabilityOfBreach.toFixed(4)),
    estimatedTimeToBreachMinutes,
    triggerPatterns,
    forecastConfidence: Number(forecastConfidence.toFixed(4)),
  };
}
