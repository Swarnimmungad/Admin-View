import cron from "node-cron";
import { inngest } from "../inngest/functions.js";
import guardModeService from "./guardModeService.js";

class GuardModeScheduler {
  constructor() {
    this.job = null;
  }

  async tick() {
    const result = await guardModeService.refreshScheduledState(new Date());
    if (!result?.changed) {
      return result;
    }

    await inngest.send({
      name: "admin/guard-mode.toggled",
      data: {
        activatedBy: "schedule",
        isActive: Boolean(result.isActive),
        timestamp: new Date().toISOString(),
      },
    });

    return result;
  }

  async start() {
    await guardModeService.ensureConfig();
    await this.tick();

    if (this.job) {
      return;
    }

    this.job = cron.schedule("* * * * *", async () => {
      try {
        await this.tick();
      } catch (error) {
        console.error("[GuardModeScheduler] Tick failed:", error.message);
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

export default GuardModeScheduler;
