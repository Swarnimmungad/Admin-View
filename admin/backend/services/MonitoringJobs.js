import { schedule } from "node-cron";
import Event from "../models/Event.js";
import DriftMetric from "../models/DriftMetric.js";
import AlertMetric from "../models/AlertMetric.js";
import Case from "../models/Case.js";

const computePSI = (recent, baseline, bins = 5) => {
  if (!recent.length || !baseline.length) return 0;
  const all = recent.concat(baseline);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const width = (max - min) / bins || 1;

  const bucket = (v) =>
    Math.min(bins - 1, Math.floor((v - min) / width));

  const dist = (arr) => {
    const counts = Array(bins).fill(0);
    arr.forEach((v) => {
      const idx = bucket(v);
      counts[idx] += 1;
    });
    return counts.map((c) => c / arr.length);
  };

  const p = dist(baseline);
  const q = dist(recent);
  const eps = 0.0001;
  let psi = 0;
  for (let i = 0; i < bins; i += 1) {
    const pi = p[i] || eps;
    const qi = q[i] || eps;
    psi += (qi - pi) * Math.log(qi / pi);
  }
  return Math.abs(psi);
};

class MonitoringJobs {
  start() {
    schedule("0 2 * * 0", async () => {
      try {
        const now = new Date();
        const recentStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        const baselineStart = new Date(
          now.getTime() - 14 * 24 * 60 * 60 * 1000
        );
        const baselineEnd = recentStart;

        const recentEvents = await Event.find({
          ts: { $gte: recentStart },
        }).lean();
        const baselineEvents = await Event.find({
          ts: { $gte: baselineStart, $lt: baselineEnd },
        }).lean();

        const recentBytes = recentEvents.map((e) => e.network?.bytes_out || 0);
        const baselineBytes = baselineEvents.map(
          (e) => e.network?.bytes_out || 0
        );
        const recentFiles = recentEvents.map((e) => e.file_action?.count || 0);
        const baselineFiles = baselineEvents.map(
          (e) => e.file_action?.count || 0
        );

        const psiBytes = computePSI(recentBytes, baselineBytes);
        const psiFiles = computePSI(recentFiles, baselineFiles);

        const metrics = [
          { feature: "bytes_out", value: psiBytes },
          { feature: "file_ops", value: psiFiles },
        ];

        for (const m of metrics) {
          const threshold = 0.2;
          const status = m.value >= 0.5 ? "alert" : m.value >= 0.2 ? "warning" : "ok";
          await DriftMetric.create({
            feature: m.feature,
            value: m.value,
            threshold,
            status,
            computedAt: new Date(),
          });
        }
      } catch {
        // ignore drift failures
      }
    });

    schedule("5 2 * * *", async () => {
      try {
        const today = new Date();
        const dateKey = today.toISOString().slice(0, 10);
        const closed = await Case.find({
          status: "closed",
          updatedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        }).lean();

        const byAdmin = {};
        closed.forEach((c) => {
          (c.actions || []).forEach((a) => {
            if (!a.actorId) return;
            if (!byAdmin[a.actorId]) {
              byAdmin[a.actorId] = { total: 0, falsePositives: 0 };
            }
            byAdmin[a.actorId].total += 1;
            if (c.outcome === "confirmed_benign") {
              byAdmin[a.actorId].falsePositives += 1;
            }
          });
        });

        for (const adminId of Object.keys(byAdmin)) {
          const stat = byAdmin[adminId];
          await AlertMetric.updateOne(
            { adminId, date: dateKey },
            {
              $set: {
                falsePositives: stat.falsePositives,
                totalAlerts: stat.total,
              },
            },
            { upsert: true }
          );
        }
      } catch {
        // ignore alert metric failures
      }
    });
  }
}

export default MonitoringJobs;
