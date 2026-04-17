import cron from "node-cron";
import CollusionAlert from "../models/CollusionAlert.js";
import { inngest } from "../inngest/functions.js";
import { runCollusionAnalysis } from "../services/collusionService.js";

const ALERT_DEDUPE_WINDOW_MS = 10 * 60 * 1000;

class CollusionScheduler {
  constructor() {
    this.job = null;
  }

  async shouldSuppressAlert(group) {
    const tenMinutesAgo = new Date(Date.now() - ALERT_DEDUPE_WINDOW_MS);
    const employeeIds = [...new Set(group.employeeIds || [])].sort();
    if (!employeeIds.length) return true;

    const existing = await CollusionAlert.findOne({
      timestamp: { $gte: tenMinutesAgo },
      employeeIds: { $all: employeeIds, $size: employeeIds.length },
    })
      .sort({ timestamp: -1 })
      .lean();

    return Boolean(existing);
  }

  async tick() {
    const result = await runCollusionAnalysis();
    if (result?.skipped || !result?.snapshot) {
      return result;
    }

    for (const group of result.candidates || []) {
      if (await this.shouldSuppressAlert(group)) {
        continue;
      }

      await inngest.send({
        name: "admin/collusion.detected",
        data: {
          groupId: group.groupId,
          employeeIds: group.employeeIds,
          groupCollusionScore: group.groupCollusionScore,
          dominantPattern: group.dominantPattern,
          snapshotId: result.snapshot.snapshotId,
          timestamp: result.snapshot.timestamp,
        },
      });
    }

    return result;
  }

  async start() {
    await this.tick();
    if (this.job) return;

    this.job = cron.schedule("*/2 * * * *", async () => {
      try {
        await this.tick();
      } catch (error) {
        console.error("[CollusionScheduler] Tick failed:", error.message);
      }
    });
  }

  async stop() {
    if (this.job) {
      this.job.stop();
      this.job = null;
    }
  }
}

export default CollusionScheduler;

