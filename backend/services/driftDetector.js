import EmployeeBaseline from "../models/EmployeeBaseline.js";
import AdminNotification from "../models/AdminNotification.js";
import { securityLog } from "../utils/securityLogger.js";

export async function detectBehavioralDrift(
  employeeId,
  currentItsScore,
  currentWorkflow
) {
  const baseline = await EmployeeBaseline.findOne({ employeeId }).lean();
  if (!baseline || Number(baseline.sampleCount || 0) < 20) return null;

  const hour = new Date().getHours();
  const currentShift =
    hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";

  const shiftProfile = (baseline.shiftProfiles || []).find(
    (item) => item.shift === currentShift
  );
  if (!shiftProfile || Number(shiftProfile.sampleCount || 0) < 5) return null;

  const driftThreshold = Number(process.env.DRIFT_THRESHOLD || 0.25);
  const driftMagnitude = Number(currentItsScore || 0) - Number(shiftProfile.avgItsScore || 0);
  const riskyWorkflows = new Set([
    "file_transfer",
    "data_exfiltration",
    "unauthorized_software",
  ]);
  const workflow = String(currentWorkflow || "other");
  const workflowIsAnomalous =
    !((shiftProfile.commonWorkflows || []).includes(workflow)) &&
    riskyWorkflows.has(workflow);

  if (driftMagnitude < driftThreshold && !workflowIsAnomalous) return null;

  const driftEvent = {
    employeeId,
    currentShift,
    currentItsScore: Number(currentItsScore || 0),
    shiftBaselineScore: Number(shiftProfile.avgItsScore || 0),
    driftMagnitude: Number(driftMagnitude.toFixed(4)),
    currentWorkflow: workflow,
    shiftNormalWorkflows: shiftProfile.commonWorkflows || [],
    workflowIsAnomalous,
    detectedAt: new Date(),
  };

  await AdminNotification.create({
    type: "drift_detected",
    employeeId,
    data: driftEvent,
    priority:
      driftMagnitude >= 0.4 || workflowIsAnomalous ? "high" : "medium",
  });

  await securityLog({
    level: "WARN",
    category: "FORECAST",
    employeeId,
    message: `Behavioral drift detected during ${currentShift} shift: score ${Number(
      currentItsScore || 0
    ).toFixed(2)} vs baseline ${Number(shiftProfile.avgItsScore || 0).toFixed(2)}`,
    metadata: driftEvent,
  });

  if (driftMagnitude >= 0.35 && global.workflowService) {
    void global.workflowService.emit("drift/significant.detected", driftEvent);
  }

  return driftEvent;
}
