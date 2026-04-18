import axios from "axios";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";

export async function matchEmployeeDNA(employeeId, keystrokeDNA) {
  try {
    const response = await axios.post(`${ML_BASE_URL}/dna/match`, {
      employeeId,
      dnav: keystrokeDNA,
    }, {
      timeout: 5000,
    });
    return response.data || { similarityScore: 1.0, isMatch: true, meanZScore: 0, profileReady: false };
  } catch {
    return { similarityScore: 1.0, isMatch: true, meanZScore: 0, profileReady: false };
  }
}

export function computeDNABoost(dnaResult) {
  if (!dnaResult?.profileReady) return 0.0;
  const similarityScore = Number(dnaResult?.similarityScore || 1.0);
  const isMatch = Boolean(dnaResult?.isMatch);
  if (!isMatch && similarityScore < 0.4) return 0.45;
  if (!isMatch && similarityScore < 0.55) return 0.32;
  if (!isMatch && similarityScore < 0.72) return 0.18;
  if (isMatch && similarityScore < 0.8) return 0.05;
  return 0.0;
}
