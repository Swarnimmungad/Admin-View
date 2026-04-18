import axios from "axios";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";

export async function getZeroDayScore(featureVector, employeeId) {
  try {
    const response = await axios.post(`${ML_BASE_URL}/isolation/score`, {
      featureVector,
      employeeId,
    }, {
      timeout: 5000,
    });
    return {
      anomalyScore: Number(response.data?.anomalyScore || 0),
      isAnomaly: Boolean(response.data?.isAnomaly),
      rawDecisionScore: Number(response.data?.rawDecisionScore || 0),
      modelReady: Boolean(response.data?.modelReady),
    };
  } catch {
    return { anomalyScore: 0.0, isAnomaly: false, rawDecisionScore: 0.0, modelReady: false };
  }
}

export function computeZeroDayBoost(anomalyScore, isAnomaly, modelReady = true) {
  if (!modelReady) return 0.0;
  if (isAnomaly === true && anomalyScore >= 0.85) return 0.2;
  if (isAnomaly === true && anomalyScore >= 0.7) return 0.14;
  if (isAnomaly === true && anomalyScore >= 0.55) return 0.08;
  if (isAnomaly === false && anomalyScore >= 0.75) return 0.04;
  return 0.0;
}
