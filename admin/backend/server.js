import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

// Import routes
import adminAuthRoutes from "./routes/adminAuth.js";
import analyticsRoutes from "./routes/analytics.js";
import monitoringRoutes from "./routes/monitoring.js";
import reportsRoutes from "./routes/reports.js";
import alertsRoutes from "./routes/alerts.js";
// Fixed import name to match your existing file
import employeesRoutes from "./routes/employee.js";
import visualRoutes from "./routes/visual.js";
import adminAuthMiddleware from "./middleware/adminAuth.js";
import casesRoutes from "./routes/cases.js";
import configRoutes from "./routes/config.js";
import evidenceRoutes from "./routes/evidence.js";
import metricsRoutes from "./routes/metrics.js";
import auditRoutes from "./routes/audit.js";
import sessionReplayRoutes from "./routes/sessionReplay.js";
import guardModeRoutes from "./routes/guardMode.js";
import collusionRoutes from "./routes/collusion.js";
import forecastRoutes from "./routes/forecast.js";
import warRoomRoutes from "./routes/warRoom.js";
import nlQueryRoutes from "./routes/nlQuery.js";
import aiAssistantRoutes from "./routes/aiAssistant.js";
import employeeActionsRoutes from "./routes/employeeActions.js";
import testRoutes from "./routes/test.js";
import workspaceAccessRoutes from "./routes/workspaceAccess.js";
import workspaceRoutes from "./routes/workspaces.js";
import systemRoutes from "./routes/system.js";
import { serve } from "inngest/express";
import { allFunctions, inngest } from "./inngest/functions.js";
import { runExpiredAccessCleanup } from "./jobs/expiredAccessCleanup.js";

// Import Services
import SchedulerService from "./services/Scheduler.js";
import DataSyncService from "./services/DataSync.js";
import KafkaIngestService from "./services/KafkaIngestService.js";
import ConfigService from "./services/ConfigService.js";
import RetentionService from "./services/RetentionService.js";
import SeedService from "./services/SeedService.js";
import MonitoringJobs from "./services/MonitoringJobs.js";
import GuardModeScheduler from "./services/guardModeScheduler.js";
import CollusionScheduler from "./jobs/collusionScheduler.js";
import { logger } from "./utils/logger.js";

dotenv.config();

const groqKey = process.env.GROQ_API_KEY;
if (!groqKey || !groqKey.startsWith("gsk_")) {
  console.error("[Groq] CRITICAL: GROQ_API_KEY missing or invalid");
  console.error("[Groq] Must start with gsk_ - check admin/backend/.env");
} else {
  console.log("[Groq] API key loaded OK, length:", groqKey.length);
}

const app = express();
const PORT = process.env.ADMIN_PORT || 5001;
const parseOrigins = (value) =>
  (value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const allowedOrigins = [
  ...parseOrigins(process.env.CORS_ALLOWED_ORIGINS),
  process.env.ADMIN_FRONTEND_URL,
  process.env.EMPLOYEE_FRONTEND_URL,
  process.env.FRONTEND_URL,
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
    "X-HTTP-Method-Override",
    "X-Device-Id",
  ],
  optionsSuccessStatus: 200,
  preflightContinue: false,
};

// Initialize Services
const scheduler = new SchedulerService();
const guardModeScheduler = new GuardModeScheduler();
const collusionScheduler = new CollusionScheduler();
let dataSyncService = null;
const kafkaIngestService = new KafkaIngestService();
const configService = new ConfigService();
const retentionService = new RetentionService(configService);
const seedService = new SeedService();
const monitoringJobs = new MonitoringJobs();

// Request logging middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  const userAgent = req.headers["user-agent"] || "Unknown";
  next();
});

// Security middleware - Enhanced
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'", "ws:", "wss:"],
      },
    },
  }),
);

// Rate limiting - Enhanced

// Stricter rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  skip: (req) => {
    if (process.env.NODE_ENV === "production") return false;
    const email = String(req.body?.email || "").toLowerCase();
    return email.endsWith("@adminview.internal");
  },
  message: {
    error: "Too many authentication attempts, please try again later.",
    retryAfter: 15 * 60,
  },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/refresh", authLimiter);

// CORS Configuration - Restricted to allowlist origins
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
// Body parsing - Enhanced with security
app.use(
  express.json({
    limit: "10mb",
    verify: (req, res, buf) => {
      try {
        JSON.parse(buf);
      } catch (e) {
        res.status(400).json({
          error: "Invalid JSON",
          message: "Request body contains invalid JSON",
        });
        throw new Error("Invalid JSON");
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Initialize DataSync Service
const initializeDataSync = async () => {
  try {
    dataSyncService = new DataSyncService();

    // Wait for DataSync to be ready with timeout
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("DataSync initialization timeout"));
      }, 30000); // 30 second timeout

      const checkReady = () => {
        if (
          dataSyncService.employeeModels.Employee &&
          dataSyncService.employeeModels.FullTrackingParameters &&
          dataSyncService.employeeModels.Session
        ) {
          clearTimeout(timeout);
          resolve();
        } else {
          setTimeout(checkReady, 1000);
        }
      };
      checkReady();
    });

    // Start automated sync processes
    // Initial sync after 5 seconds
    setTimeout(async () => {
      try {
        await dataSyncService.syncThreatData("hourly");
      } catch (error) {
        logger.error("admin_initial_sync_failed", { error: error.message });
      }
    }, 5000);

    // Hourly sync
    const hourlyInterval = setInterval(
      async () => {
        try {
          await dataSyncService.syncThreatData("hourly");
        } catch (error) {
          logger.error("admin_hourly_sync_failed", { error: error.message });
        }
      },
      60 * 60 * 1000,
    ); // 1 hour

    // Daily sync
    const dailyInterval = setInterval(
      async () => {
        try {
          await dataSyncService.syncThreatData("daily");
        } catch (error) {
          logger.error("admin_daily_sync_failed", { error: error.message });
        }
      },
      24 * 60 * 60 * 1000,
    ); // 24 hours

    // Store intervals for cleanup
    dataSyncService.intervals = { hourlyInterval, dailyInterval };

    return dataSyncService;
  } catch (error) {
    logger.error("admin_datasync_init_failed", { error: error.message });
    throw error;
  }
};

// Health check endpoint - Enhanced
app.get("/health", async (req, res) => {
  try {
    const schedulerStatus = scheduler.getJobsStatus();
    const dbStatus =
      mongoose.connection.readyState === 1 ? "connected" : "disconnected";
    const dataSyncStatus = dataSyncService ? "initialized" : "pending";

    // Memory usage
    const memUsage = process.memoryUsage();
    const memoryUsageMB = {
      rss: Math.round(memUsage.rss / 1024 / 1024),
      heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
      heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
      external: Math.round(memUsage.external / 1024 / 1024),
    };

    // CPU usage
    const cpuUsage = process.cpuUsage();

    const healthData = {
      status: "healthy",
      message: "ThreatGuard AI Admin Server is running",
      services: {
        api: "running",
        database: dbStatus,
        dataSync: dataSyncStatus,
        scheduler: schedulerStatus.status || "unknown",
      },
      system: {
        uptime: Math.floor(process.uptime()),
        uptimeHuman: formatUptime(process.uptime()),
        memoryUsage: memoryUsageMB,
        cpuUsage: {
          user: Math.round(cpuUsage.user / 1000),
          system: Math.round(cpuUsage.system / 1000),
        },
        nodeVersion: process.version,
        platform: process.platform,
        pid: process.pid,
        env: process.env.NODE_ENV || "development",
      },
      scheduler: schedulerStatus,
      dataSync: dataSyncService
        ? {
            status: "active",
            models: Object.keys(dataSyncService.employeeModels).length,
            lastSync: new Date().toISOString(),
          }
        : null,
      timestamp: new Date().toISOString(),
    };

    // Check if any critical services are down
    const criticalServices = [dbStatus, dataSyncStatus];
    const isHealthy = criticalServices.every(
      (service) =>
        service === "connected" ||
        service === "initialized" ||
        service === "running",
    );

    res.status(isHealthy ? 200 : 503).json(healthData);
  } catch (error) {
    res.status(503).json({
      status: "unhealthy",
      message: "Health check failed",
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// Core admin APIs
app.use("/api/cases", casesRoutes);
app.use("/api/config", configRoutes);
app.use("/api/evidence", evidenceRoutes);
app.use("/api/metrics", metricsRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/admin/audit-trail", auditRoutes);
app.use("/api/session-replay", sessionReplayRoutes);
app.use("/api/guard-mode", guardModeRoutes);
app.use("/api/collusion", collusionRoutes);
app.use("/api/forecast", forecastRoutes);
app.use("/api/war-room", warRoomRoutes);
app.use("/api/nl-query", nlQueryRoutes);
app.use("/api/ai-assistant", aiAssistantRoutes);
app.use("/api/employee-actions", employeeActionsRoutes);
app.use("/api/admin/actions", employeeActionsRoutes);
app.use("/api/admin/test", testRoutes);
app.use("/api/admin", employeeActionsRoutes);
const inngestHandler = serve({ client: inngest, functions: allFunctions });
app.use("/api/inngest", async (req, res, next) => {
  try {
    return await inngestHandler(req, res, next);
  } catch (error) {
    const message = String(error?.message || "");
    const code = String(error?.cause?.code || error?.code || "");
    const isNetworkIssue =
      /fetch failed|connect timeout|timeout/i.test(message) ||
      code === "UND_ERR_CONNECT_TIMEOUT";

    if (isNetworkIssue) {
      logger.warn("inngest_registration_deferred", {
        message,
        code: code || null,
      });
      if (!res.headersSent) {
        return res.status(202).json({
          success: false,
          deferred: true,
          message:
            "Inngest cloud registration is temporarily unavailable. Local admin APIs remain online.",
        });
      }
      return;
    }

    return next(error);
  }
});
app.use(workspaceAccessRoutes);
app.use(workspaceRoutes);

// Format uptime helper
function formatUptime(uptime) {
  const days = Math.floor(uptime / (24 * 60 * 60));
  const hours = Math.floor((uptime % (24 * 60 * 60)) / (60 * 60));
  const minutes = Math.floor((uptime % (60 * 60)) / 60);

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

// API Routes
app.use("/api/auth", adminAuthRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/monitoring", monitoringRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/alerts", alertsRoutes);
app.use("/api/employees", employeesRoutes);
app.use("/api/visual", visualRoutes);
app.use(systemRoutes);

app.get("/api/admin/maintenance/fix-online-flags", adminAuthMiddleware, async (req, res) => {
  try {
    if (!dataSyncService?.employeeModels?.Employee) {
      return res.status(503).json({
        success: false,
        message: "Employee data connection is not ready",
      });
    }

    const Employee = dataSyncService.employeeModels.Employee;
    const cutoff = new Date(Date.now() - 10 * 60 * 1000);
    const result = await Employee.updateMany(
      {
        $or: [
          { lastSeen: { $lt: cutoff } },
          { lastSeen: { $exists: false } },
          { lastSeen: null },
        ],
      },
      { $set: { isOnline: false } }
    );

    res.json({
      fixed: result.modifiedCount,
      message: `Marked ${result.modifiedCount} users offline. Remove this route now.`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fix online flags",
      error: error.message,
    });
  }
});

app.get("/api/admin/maintenance/clean-workflow-junk", adminAuthMiddleware, async (req, res) => {
  try {
    await dataSyncService.setupEmployeeDBConnection();
    const employeeDB = dataSyncService.employeeDB;

    if (!employeeDB) {
      return res.status(503).json({
        success: false,
        message: "Employee data connection is not ready",
      });
    }

    const result = await employeeDB.collection("workflow_events").deleteMany({
      $or: [
        { workflowCategory: "workflow_observed" },
        { detectedWorkflow: "workflow_observed" },
        { riskLevel: { $exists: false } },
        { riskLevel: null },
        { confidence: 0, riskScore: { $lt: 0.15 } },
        { confidenceScore: 0, riskIndicators: { $in: [[], null] } },
      ],
    });

    res.json({
      success: true,
      deleted: result.deletedCount,
      message: "Junk records cleaned. Remove this route now.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to clean workflow junk",
      error: error.message,
    });
  }
});

// Enhanced Scheduler control endpoints
app.get("/api/scheduler/status", (req, res) => {
  try {
    const status = scheduler.getJobsStatus();
    res.json({
      success: true,
      data: {
        ...status,
        dataSync: {
          status: dataSyncService ? "active" : "inactive",
          lastSync: dataSyncService ? new Date() : null,
          models: dataSyncService
            ? Object.keys(dataSyncService.employeeModels).length
            : 0,
        },
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to get scheduler status",
      error: error.message,
    });
  }
});

app.post("/api/scheduler/restart", async (req, res) => {
  try {
    scheduler.stopAllJobs();

    await new Promise((resolve) => setTimeout(resolve, 2000)); // Wait 2 seconds

    scheduler.startAllJobs();

    // Restart DataSync processes
    if (dataSyncService) {
      // Clear existing intervals
      if (dataSyncService.intervals) {
        clearInterval(dataSyncService.intervals.hourlyInterval);
        clearInterval(dataSyncService.intervals.dailyInterval);
      }

      // Trigger immediate sync
      setTimeout(async () => {
        try {
          await dataSyncService.syncThreatData("hourly");
        } catch (error) {
          logger.error("admin_datasync_restart_sync_failed", {
            error: error.message,
          });
        }
      }, 1000);
    }

    res.json({
      success: true,
      message: "Scheduler and DataSync restarted successfully",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error("admin_scheduler_restart_failed", { error: error.message });
    res.status(500).json({
      success: false,
      message: "Failed to restart scheduler",
      error: error.message,
    });
  }
});

// Manual sync trigger endpoint - NEW
app.post("/api/sync/trigger", async (req, res) => {
  try {
    const { type = "hourly" } = req.body;

    if (!dataSyncService) {
      return res.status(503).json({
        success: false,
        message: "DataSync service not initialized",
      });
    }
    const startTime = Date.now();

    await dataSyncService.syncThreatData(type);

    const duration = Date.now() - startTime;

    res.json({
      success: true,
      message: `${type} sync completed successfully`,
      duration: `${duration}ms`,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error("admin_manual_sync_failed", { error: error.message });
    res.status(500).json({
      success: false,
      message: "Manual sync failed",
      error: error.message,
    });
  }
});

// System information endpoint - NEW
app.get("/api/system/info", (req, res) => {
  try {
    const memUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();

    res.json({
      success: true,
      data: {
        system: {
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          uptime: Math.floor(process.uptime()),
          uptimeHuman: formatUptime(process.uptime()),
          pid: process.pid,
          environment: process.env.NODE_ENV || "development",
        },
        memory: {
          rss: Math.round(memUsage.rss / 1024 / 1024),
          heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
          heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
          external: Math.round(memUsage.external / 1024 / 1024),
        },
        cpu: {
          user: cpuUsage.user,
          system: cpuUsage.system,
        },
        database: {
          status:
            mongoose.connection.readyState === 1 ? "connected" : "disconnected",
          host: mongoose.connection.host,
          name: mongoose.connection.name,
          readyState: mongoose.connection.readyState,
        },
        dataSync: {
          status: dataSyncService ? "active" : "inactive",
          models: dataSyncService
            ? Object.keys(dataSyncService.employeeModels).length
            : 0,
          connected: !!dataSyncService?.employeeDB,
        },
      },
      generated: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to get system information",
      error: error.message,
    });
  }
});

// DataSync status endpoint - NEW
app.get("/api/sync/status", (req, res) => {
  try {
    if (!dataSyncService) {
      return res.json({
        success: true,
        data: {
          status: "not_initialized",
          message: "DataSync service not initialized",
        },
      });
    }

    res.json({
      success: true,
      data: {
        status: "active",
        models: Object.keys(dataSyncService.employeeModels),
        modelCount: Object.keys(dataSyncService.employeeModels).length,
        databaseConnected: !!dataSyncService.employeeDB,
        lastSync: new Date().toISOString(),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to get DataSync status",
      error: error.message,
    });
  }
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error("admin_request_error", {
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
  });

  // Don't leak error details in production
  const isDev = process.env.NODE_ENV === "development";

  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal server error",
    ...(isDev && {
      error: err.message,
      stack: err.stack,
    }),
    timestamp: new Date().toISOString(),
  });
});

// 404 handler for API routes
app.use("/api/*", (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint ${req.originalUrl} not found`,
    availableEndpoints: [
      "/api/auth/*",
      "/api/monitoring/*",
      "/api/analytics/*",
      "/api/employees/*",
      "/api/alerts/*",
      "/api/admin/*",
      "/api/reports/*",
      "/api/scheduler/*",
      "/api/sync/*",
      "/api/system/*",
    ],
  });
});

// MongoDB Connection with retry logic
const connectToMongoDB = async (retries = 5) => {
  try {
    const connectionString =
      process.env.ADMIN_MONGODB_URI ||
      "mongodb://localhost:27017/adminview_admin";

    await mongoose.connect(connectionString, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      bufferCommands: false,
      // Remove deprecated bufferMaxEntries option
      // bufferMaxEntries: 0, // REMOVE THIS LINE
    });
    // Set up connection event listeners
    mongoose.connection.on("error", (err) => {
      logger.error("admin_mongodb_error", { error: err.message });
    });

    mongoose.connection.on("disconnected", () => {
      logger.warn("admin_mongodb_disconnected");
    });

    mongoose.connection.on("reconnected", () => {
    });

    // Initialize services after DB connection
    try {
      await initializeDataSync();
      await scheduler.initialize();
      await guardModeScheduler.start();
      await collusionScheduler.start();
    } catch (error) {
      logger.error("admin_services_init_failed", { error: error.message });
    }
  } catch (error) {
    logger.error("admin_mongodb_connect_failed", {
      attempt: 6 - retries,
      error: error.message,
    });
    logger.info("admin_mongodb_connected", {
      database: mongoose.connection.name,
    });

    if (retries > 0) {
      setTimeout(() => connectToMongoDB(retries - 1), 5000);
    } else {
      logger.error("admin_mongodb_connect_exhausted");
      process.exit(1);
    }
  }
};

// Enhanced graceful shutdown handling
const gracefulShutdown = async (signal) => {
  try {
    // Stop accepting new requests
    // Clear DataSync intervals
    if (dataSyncService?.intervals) {
      clearInterval(dataSyncService.intervals.hourlyInterval);
      clearInterval(dataSyncService.intervals.dailyInterval);
    }

    // Shutdown scheduler
    if (scheduler) {
      await scheduler.shutdown();
    }
    if (guardModeScheduler) {
      await guardModeScheduler.stop();
    }

    // Close database connections
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
    }
    process.exit(0);
  } catch (error) {
    logger.error("admin_shutdown_error", { error: error.message });
    process.exit(1);
  }
};

// Signal handlers
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

// Handle uncaught exceptions
process.on("uncaughtException", (err) => {
  logger.error("admin_uncaught_exception", { error: err.message });
  gracefulShutdown("UNCAUGHT_EXCEPTION");
});

process.on("unhandledRejection", (reason, promise) => {
  logger.error("admin_unhandled_rejection", {
    reason: reason?.message || String(reason),
  });
  gracefulShutdown("UNHANDLED_REJECTION");
});

// Enhanced server startup
const startServer = async () => {
  try {
    // Connect to MongoDB first
    await connectToMongoDB();

    await seedService.ensureDefaults();
    if (process.env.NODE_ENV !== "production") {
      await seedService.seedTestAdmins().catch((error) => {
        console.error("[SeedTestAdmins] Failed:", error.message);
      });
      const { assignOrphanEmployees } = await import(
        "./scripts/assignOrphanEmployees.js"
      );
      await assignOrphanEmployees().catch((error) => {
        console.warn("[Startup] Employee assignment:", error.message);
      });
    }
    await runExpiredAccessCleanup().catch((error) => {
      console.error("[WorkspaceCleanup] Startup failed:", error.message);
    });

    setInterval(() => {
      runExpiredAccessCleanup().catch((error) => {
        console.error("[WorkspaceCleanup] Failed:", error.message);
      });
    }, 15 * 60 * 1000);

    retentionService.start();
    monitoringJobs.start();

    // Start Kafka ingest (admin activity stream)
    try {
      await kafkaIngestService.start();
    } catch (error) {
      logger.error("admin_kafka_ingest_failed", { error: error.message });
    }

    // Start the HTTP server
    const server = app.listen(PORT, () => {
      console.log(`Admin Backend: http://localhost:${PORT}`);
      console.log(`Admin Health: http://localhost:${PORT}/health`);
      logger.info("admin_backend_started", {
        port: Number(PORT),
        env: process.env.NODE_ENV || "development",
      });
    });

    // Handle server errors
    server.on("error", (err) => {
      if (err.code === "EADDRINUSE") {
        logger.error("admin_port_in_use", { port: Number(PORT) });
        process.exit(1);
      } else {
        logger.error("admin_server_error", { error: err.message });
      }
    });

    // Set server timeout
    server.timeout = 60000; // 60 seconds

    return server;
  } catch (error) {
    logger.error("admin_start_failed", { error: error.message });
    process.exit(1);
  }
};

// Initialize the server
startServer();

export default app;
