import ItsScoreHistory from "../models/ItsScoreHistory.js";
import WorkflowEvent from "../models/WorkflowEvent.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";

export async function detectAnomalyClusters() {
  const clusters = [];
  const windowMs = 30 * 60 * 1000;
  const cutoff = new Date(Date.now() - windowMs);
  const threshold = getBreachThreshold();

  const recentHighRisk = await ItsScoreHistory.find({
    itsScore: { $gte: threshold },
    recordedAt: { $gte: cutoff },
  }).lean();

  const byEmployee = recentHighRisk.reduce((acc, row) => {
    const employeeId = row.employeeId;
    if (!employeeId) return acc;
    if (!acc[employeeId]) acc[employeeId] = [];
    acc[employeeId].push(row);
    return acc;
  }, {});

  const elevatedEmployees = Object.keys(byEmployee);
  if (elevatedEmployees.length >= 2) {
    const avgScore =
      recentHighRisk.reduce((sum, row) => sum + Number(row.itsScore || 0), 0) /
      Math.max(1, recentHighRisk.length);

    const allTriggers = recentHighRisk.flatMap((row) =>
      Array.isArray(row.triggers) ? row.triggers : []
    );
    const triggerFreq = allTriggers.reduce((acc, trigger) => {
      const key = String(trigger || "").trim();
      if (!key) return acc;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const sharedTriggers = Object.entries(triggerFreq)
      .filter(([, count]) => count >= 2)
      .map(([trigger]) => trigger);

    clusters.push({
      clusterType: "synchronized_risk",
      employeeIds: elevatedEmployees,
      sharedPatterns: sharedTriggers,
      averageItsScore: Number(avgScore.toFixed(4)),
      detectedAt: new Date(),
      severity:
        elevatedEmployees.length >= 4
          ? "critical"
          : elevatedEmployees.length >= 3
          ? "high"
          : "medium",
      description: `${elevatedEmployees.length} employees showed synchronized risk elevation within 30 minutes.`,
    });
  }

  const recentRiskyWorkflows = await WorkflowEvent.find({
    detectedWorkflow: {
      $in: ["file_transfer", "data_exfiltration", "unauthorized_software"],
    },
    createdAt: { $gte: cutoff },
  }).lean();

  const byWorkflow = recentRiskyWorkflows.reduce((acc, row) => {
    const workflow = row.detectedWorkflow;
    if (!workflow) return acc;
    if (!acc[workflow]) acc[workflow] = new Set();
    acc[workflow].add(row.employeeId);
    return acc;
  }, {});

  for (const [workflow, employees] of Object.entries(byWorkflow)) {
    if (employees.size < 2) continue;
    clusters.push({
      clusterType: "workflow_overlap",
      employeeIds: Array.from(employees),
      sharedPatterns: [workflow],
      averageItsScore: 0,
      detectedAt: new Date(),
      severity: workflow === "data_exfiltration" ? "critical" : "high",
      description: `${employees.size} employees performing "${workflow}" within the same detection window.`,
    });
  }

  return clusters;
}
