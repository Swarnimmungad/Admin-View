import cron from "node-cron";
import DataSyncService from "./DataSync.js";

class SchedulerService {
  constructor() {
    this.dataSyncService = new DataSyncService();
    this.jobs = new Map();
    this.isInitialized = false;
  }

  // Initialize all scheduled jobs
  async initialize() {
    if (this.isInitialized) {
      return;
    }
    try {
      // Setup scheduled jobs
      this.setupHourlySync();
      this.setupDailySync();
      this.setupStartupSync();

      this.isInitialized = true;
      // Log all active jobs
      this.logActiveJobs();
    } catch (error) {
      console.error("❌ Failed to initialize scheduler:", error);
      throw error;
    }
  }

  // 1. HOURLY SYNC - Runs every hour at minute 0
  setupHourlySync() {
    const hourlyJob = cron.schedule(
      "0 * * * *",
      async () => {
        const startTime = new Date();
        try {
          await this.dataSyncService.syncThreatData("hourly");
          const endTime = new Date();
          const duration = endTime - startTime;
        } catch (error) {
          console.error("❌ HOURLY sync failed:", error);
          // Could implement alert notification to admins here
          this.notifyAdminsOfSyncFailure("hourly", error);
        }
      },
      {
        scheduled: false, // Don't start immediately
        timezone: "Asia/Kolkata", // Set to IST timezone
      }
    );

    // Store job reference
    this.jobs.set("hourly", hourlyJob);
  }

  // 2. DAILY SYNC - Runs every day at 2:00 AM IST
  setupDailySync() {
    const dailyJob = cron.schedule(
      "0 2 * * *",
      async () => {
        const startTime = new Date();
        try {
          await this.dataSyncService.syncThreatData("daily");
          const endTime = new Date();
          const duration = endTime - startTime;
          // Optional: Generate daily summary report
          await this.generateDailySummaryReport();
        } catch (error) {
          console.error("❌ DAILY sync failed:", error);
          this.notifyAdminsOfSyncFailure("daily", error);
        }
      },
      {
        scheduled: false,
        timezone: "Asia/Kolkata",
      }
    );

    this.jobs.set("daily", dailyJob);
  }

  // 3. STARTUP SYNC - Runs 30 seconds after server starts
  setupStartupSync() {
    setTimeout(async () => {
      const startTime = new Date();
      try {
        // Run both hourly and daily sync on startup
        await this.dataSyncService.syncThreatData("hourly");
        await this.dataSyncService.syncThreatData("daily");

        const endTime = new Date();
        const duration = endTime - startTime;
        // Start all scheduled jobs after successful startup sync
        this.startAllJobs();
      } catch (error) {
        console.error("❌ STARTUP sync failed:", error);
        this.startAllJobs();
      }
    }, 10000); // 30 seconds delay
  }

  // Start all scheduled jobs
  startAllJobs() {
    this.jobs.forEach((job, name) => {
      job.start();
    });
  }

  // Stop all scheduled jobs
  stopAllJobs() {
    this.jobs.forEach((job, name) => {
      job.stop();
    });
  }

  // Get status of all jobs
  getJobsStatus() {
    const status = {};

    this.jobs.forEach((job, name) => {
      status[name] = {
        running: job.running || false,
        scheduled: true,
        nextRun: this.getNextRunTime(name),
      };
    });

    return status;
  }

  // Get next run time for a job
  getNextRunTime(jobName) {
    const now = new Date();

    switch (jobName) {
      case "hourly":
        const nextHour = new Date(now);
        nextHour.setHours(now.getHours() + 1, 0, 0, 0);
        return nextHour;

      case "daily":
        const nextDay = new Date(now);
        nextDay.setDate(now.getDate() + 1);
        nextDay.setHours(2, 0, 0, 0);
        if (now.getHours() < 2) {
          nextDay.setDate(now.getDate()); // Today at 2 AM if before 2 AM
        }
        return nextDay;

      default:
        return null;
    }
  }

  // Log all active jobs
  logActiveJobs() {
    const status = this.getJobsStatus();
    Object.entries(status).forEach(([name, details]) => {
    });
  }

  // Notify admins of sync failures (implement based on your notification system)
  async notifyAdminsOfSyncFailure(syncType, error) {
    try {
      // Could send email, Slack notification, or create system alert
      // Example: Create system alert
      const SystemAlert = (await import("../models/SystemAlerts.js")).default;

      await SystemAlert.create({
        alertId: `sync-fail-${syncType}-${Date.now()}`,
        severity: "high",
        category: "system-breach",
        employeeId: "SYSTEM",
        title: `${syncType.toUpperCase()} Sync Failed`,
        description: `Automated ${syncType} data synchronization failed: ${error.message}`,
        triggerData: {
          syncType,
          error: error.message,
          timestamp: new Date(),
        },
      });
    } catch (notifyError) {
      console.error("❌ Failed to notify admins:", notifyError);
    }
  }

  // Generate daily summary report
  async generateDailySummaryReport() {
    try {
      // You can implement this to create daily reports
      // This could generate PDF reports, send emails, etc.
    } catch (error) {
      console.error("❌ Failed to generate daily summary:", error);
    }
  }

  // Graceful shutdown
  async shutdown() {
    this.stopAllJobs();
    this.isInitialized = false;
  }
}

export default SchedulerService;
