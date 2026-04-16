import ITSScore from "../models/ITSScore.js";
import guardModeService from "./guardModeService.js";

const SUSTAINED_THRESHOLD = 0.7;

export async function checkSustainedBreach(employeeId, sessionId) {
  if (!employeeId) return false;

  const config = await guardModeService.getConfig();
  const durationMs = Number(config?.sustainedBreachDurationMs || 90000);
  const now = Date.now();
  const windowStart = new Date(now - durationMs);
  const lookbackStart = new Date(now - 4 * 60 * 1000);

  const query = {
    employeeId,
    timestamp: { $gte: lookbackStart },
  };
  if (sessionId) {
    query.sessionId = sessionId;
  }

  const scores = await ITSScore.find(query)
    .sort({ timestamp: 1 })
    .select("employeeId sessionId its_score timestamp")
    .lean();

  const windowScores = scores.filter((entry) => new Date(entry.timestamp).getTime() >= windowStart.getTime());
  if (windowScores.length < 2) {
    return false;
  }

  const earliest = new Date(windowScores[0].timestamp).getTime();
  if (earliest > windowStart.getTime() + 15000) {
    return false;
  }

  return windowScores.every((entry) => Number(entry.its_score) >= SUSTAINED_THRESHOLD);
}

export default checkSustainedBreach;
