import cron from "node-cron";
import axios from "axios";
import FullTrackingParameters from "../models/FullTrackingParameters.js";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";

function buildFeatureVector(record) {
  const behavior = record.behavior || {};
  const systemUsage = record.systemUsage || {};
  return [
    Number(behavior.keystrokes || record.keystrokeDynamics?.typingSpeed || 0),
    Number(behavior.typingSpeed || record.keystrokeDynamics?.typingSpeed || 0),
    Number(record.keystrokeDynamics?.backspaceRatio || 0),
    Number(record.keystrokeDynamics?.specialKeyRate || 0),
    Number(behavior.copyPasteActivity || systemUsage.copyPasteActivity || 0),
    Number(behavior.appsUsed || 0),
    0,
    Number(record.externalDeviceActivity?.usbConnections || 0),
    Number(behavior.copyPasteActivity || 0),
    Number(behavior.scrollCount || 0),
    0,
    0,
    Number(record.sessionData?.duration || 0),
    Number(record.sessionData?.loginFrequency || 1),
    0,
    Number(record.visualMonitoring?.contentRiskScore || 0),
    0.2,
    0,
    Number(behavior.focusScore || 0),
    Number(record.visualMonitoring?.screenshotCount || 0),
  ];
}

async function runIsolationForestRetrain() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const records = await FullTrackingParameters.find({ timestamp: { $gte: since } }).lean();
  const sessionVectors = records.map(buildFeatureVector).filter((vector) => vector.length === 20);
  const response = await axios.post(`${ML_BASE_URL}/isolation/train`, {
    employeeId: "org-wide",
    sessionVectors,
  }, { timeout: 30000 });
  console.log("[IsolationForestRetrainer]", response.data);
}

export function scheduleIsolationForestRetrainer() {
  cron.schedule("0 2 * * *", () => {
    void runIsolationForestRetrain().catch((error) => {
      console.error("[IsolationForestRetrainer]", error.message);
    });
  });
}

export { runIsolationForestRetrain };
