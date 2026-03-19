import ItsScoreHistory from "../models/ItsScoreHistory.js";
import WorkflowEvent from "../models/WorkflowEvent.js";
import EmployeeBaseline from "../models/EmployeeBaseline.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";

export async function updateEmployeeBaseline(employeeId) {
  const minObservations = 20;
  const history = await ItsScoreHistory.find({ employeeId })
    .sort({ recordedAt: -1 })
    .limit(100)
    .lean();

  if (history.length < minObservations) return;

  const scores = history.map((item) => Number(item.itsScore || 0));
  const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
  const variance =
    scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) /
    Math.max(1, scores.length);
  const stdDev = Math.sqrt(Math.max(0, variance));

  const allTriggers = history.flatMap((item) =>
    Array.isArray(item.triggers) ? item.triggers : []
  );
  const triggerFreq = allTriggers.reduce((acc, trigger) => {
    const key = String(trigger || "").trim();
    if (!key) return acc;
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const normalRiskIndicators = Object.entries(triggerFreq)
    .filter(([, count]) => count / history.length >= 0.4)
    .map(([trigger]) => trigger);

  const workflowEvents = await WorkflowEvent.find({ employeeId })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  const workflowFreq = workflowEvents.reduce((acc, event) => {
    const key = String(event.detectedWorkflow || "").trim();
    if (!key) return acc;
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const workflowDenominator = Math.max(1, workflowEvents.length);
  const normalWorkflows = Object.entries(workflowFreq)
    .filter(([, count]) => count / workflowDenominator >= 0.6)
    .map(([workflow]) => workflow);

  const shiftMap = {
    morning: { scores: [], workflows: [] },
    afternoon: { scores: [], workflows: [] },
    evening: { scores: [], workflows: [] },
    night: { scores: [], workflows: [] },
  };

  for (const record of history) {
    const hour = new Date(record.recordedAt).getHours();
    const shift =
      hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
    shiftMap[shift].scores.push(Number(record.itsScore || 0));
    shiftMap[shift].workflows.push(
      ...(Array.isArray(record.triggers) ? record.triggers : [])
    );
  }

  const shiftProfiles = Object.entries(shiftMap)
    .filter(([, data]) => data.scores.length > 0)
    .map(([shift, data]) => ({
      shift,
      avgItsScore:
        data.scores.reduce((sum, score) => sum + score, 0) /
        Math.max(1, data.scores.length),
      commonWorkflows: [...new Set(data.workflows.map((item) => String(item || "").trim()).filter(Boolean))].slice(0, 5),
      sampleCount: data.scores.length,
    }));

  await EmployeeBaseline.findOneAndUpdate(
    { employeeId },
    {
      normalWorkflows,
      normalRiskIndicators,
      baselineItsScore: mean,
      itsScoreStdDev: stdDev,
      shiftProfiles,
      lastUpdated: new Date(),
      sampleCount: history.length,
    },
    { upsert: true }
  );
}

export async function adjustScoreForBaseline(employeeId, rawScore, currentTriggers = []) {
  const baseline = await EmployeeBaseline.findOne({ employeeId }).lean();
  const threshold = getBreachThreshold();
  if (!baseline || Number(baseline.sampleCount || 0) < 20) {
    return {
      adjustedScore: Number(rawScore || 0),
      isGenuineAnomaly: Number(rawScore || 0) >= threshold,
      suppressedTriggers: [],
    };
  }

  const baselineTriggers = new Set(baseline.normalRiskIndicators || []);
  const suppressedTriggers = currentTriggers.filter((trigger) => baselineTriggers.has(trigger));
  const genuineTriggers = currentTriggers.filter((trigger) => !baselineTriggers.has(trigger));

  const suppressionFactor =
    currentTriggers.length > 0 ? suppressedTriggers.length / currentTriggers.length : 0;
  const adjustedScore = Number(rawScore || 0) * (1 - suppressionFactor * 0.3);

  const stdDev = Number(baseline.itsScoreStdDev || 0.1) || 0.1;
  const zScore = (Number(rawScore || 0) - Number(baseline.baselineItsScore || 0)) / stdDev;
  const isGenuineAnomaly = zScore > 2.0 && genuineTriggers.length > 0;

  return {
    adjustedScore: Math.max(0, Math.min(1, adjustedScore)),
    isGenuineAnomaly,
    suppressedTriggers,
  };
}
