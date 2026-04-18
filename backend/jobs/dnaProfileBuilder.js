import cron from "node-cron";
import axios from "axios";
import FullTrackingParameters from "../models/FullTrackingParameters.js";

const ML_BASE_URL = process.env.ML_MODEL_URL || "http://localhost:8000";

async function runDnaProfileBuilder() {
  const groups = await FullTrackingParameters.aggregate([
    { $match: { keystrokeDNA: { $exists: true } } },
    { $group: { _id: "$employeeId", count: { $sum: 1 } } },
  ]);

  for (const group of groups) {
    const employeeId = String(group._id || "");
    if (!employeeId) continue;

    const statusResponse = await axios.get(`${ML_BASE_URL}/dna/status/${encodeURIComponent(employeeId)}`, { timeout: 5000 }).catch(() => ({ data: { profileReady: false } }));
    const profileReady = Boolean(statusResponse.data?.profileReady);

    if (!profileReady && Number(group.count || 0) >= 30) {
      const vectors = await FullTrackingParameters.find({ employeeId })
        .sort({ timestamp: 1 })
        .select("keystrokeDNA")
        .lean();
      await axios.post(`${ML_BASE_URL}/dna/build`, {
        employeeId,
        vectors: vectors.map((item) => item.keystrokeDNA).filter(Boolean),
      }, { timeout: 20000 });
      console.log(`[DNAProfileBuilder] Built profile for ${employeeId}`);
      continue;
    }

    if (profileReady) {
      const latest = await FullTrackingParameters.findOne({ employeeId })
        .sort({ timestamp: -1 })
        .select("keystrokeDNA")
        .lean();
      if (latest?.keystrokeDNA) {
        await axios.post(`${ML_BASE_URL}/dna/update`, {
          employeeId,
          dnav: latest.keystrokeDNA,
        }, { timeout: 10000 });
        console.log(`[DNAProfileBuilder] Updated profile for ${employeeId}`);
      }
    }
  }
}

export function scheduleDnaProfileBuilder() {
  cron.schedule("0 */6 * * *", () => {
    void runDnaProfileBuilder().catch((error) => {
      console.error("[DNAProfileBuilder]", error.message);
    });
  });
}

export { runDnaProfileBuilder };
