import express, { json, urlencoded } from "express";
import pkg from "mongoose";
const { connect, connection } = pkg;
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { Server } from "socket.io";
import { createServer } from "http";
import { schedule } from "node-cron";
import fs from "fs";
import { join } from "path";
import morgan from "morgan";
import compression from "compression";
import dotenv from "dotenv";
import { Inngest } from "inngest";
import { serve } from "inngest/express";
import { logger } from "./utils/logger.js";
import { scheduleIsolationForestRetrainer } from "./jobs/isolationForestRetrainer.js";
import { scheduleDnaProfileBuilder } from "./jobs/dnaProfileBuilder.js";

dotenv.config();

import authRoutes from "./routes/auth.js";
import employeeRoutes from "./routes/employee.js";
import trackingRoutes from "./routes/tracking.js";
import agentRoutes from "./routes/agentRoutes.js";
import securityRoutes from "./routes/security.js";
import internalSessionRoutes from "./routes/internalSession.js";
import consentRoutes from "./routes/consent.js";
import artifactRoutes from "./routes/artifacts.js";
import automationRoutes from "./routes/automation.js";
import { sessionGuard } from "./middleware/sessionGuard.js";

import TrackingService from "./services/TrackingService.js";
import ModelService from "./services/ModelService.js";
import AdminKafkaService from "./services/AdminKafkaService.js";
import AdminConfigConsumer from "./services/AdminConfigConsumer.js";
import ConfigStore from "./services/ConfigStore.js";
import EvidenceService from "./services/EvidenceService.js";
import InngestWorkflowService from "./services/InngestWorkflowService.js";
import EvidenceArtifact from "./models/EvidenceArtifact.js";
import Employee from "./models/Employee.js";

const app = express();
const parseOrigins = (value) =>
  (value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const allowedOrigins = [
  ...parseOrigins(process.env.CORS_ALLOWED_ORIGINS),
  process.env.EMPLOYEE_FRONTEND_URL,
  process.env.FRONTEND_URL,
  process.env.ADMIN_FRONTEND_URL,
].filter(Boolean);

const isOriginAllowed = (origin) => !origin || allowedOrigins.includes(origin);

const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST"],
    credentials: true,
  },
});

global.trackingService = new TrackingService();
global.modelService = new ModelService();
global.adminKafkaService = new AdminKafkaService();
global.configStore = new ConfigStore();
global.evidenceService = new EvidenceService();
global.workflowService = new InngestWorkflowService();
const adminConfigConsumer = new AdminConfigConsumer();
adminConfigConsumer.start();

const inngest = new Inngest({
  id: process.env.INNGEST_APP_ID || "adminview-employee-backend",
});

const sanitizeInngestId = (value) =>
  String(value || "workflow")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const allFunctions = Array.from(global.workflowService.handlers.keys()).map(
  (eventName) =>
    inngest.createFunction(
      {
        id: `workflow-${sanitizeInngestId(eventName)}`,
        ...(eventName === "risk.score.updated"
          ? {
              throttle: {
                count: 1,
                period: "30s",
                key: "event.data.employeeId",
              },
            }
          : {}),
        ...(eventName === "terminal.policy.violation"
          ? {
              concurrency: {
                limit: 1,
                key: "event.data.employeeId",
              },
            }
          : {}),
      },
      { event: eventName },
      async ({ event }) => {
        await global.workflowService.emit(eventName, event?.data || {});
        return { ok: true, event: eventName };
      },
    ),
);

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
  }),
);

app.use(compression());

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Device-Id",
      "X-Session-Id",
    ],
  }),
);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  skip: (req) =>
    req.path.startsWith("/api/inngest") ||
    req.path === "/health" ||
    req.path === "/api/health",
  message: {
    error: "Too many requests from this IP",
    retryAfter: "15 minutes",
  },
});
app.use("/api/", limiter);

app.use(json({ limit: "10mb" }));
app.use(urlencoded({ extended: true, limit: "10mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/agent", agentRoutes);
app.use(sessionGuard);

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

const connectDB = async () => {
  try {
    const conn = await connect(
      process.env.MONGODB_URI || "mongodb://localhost:27017/adminview_employee",
      {
        useNewUrlParser: true,
        useUnifiedTopology: true,
      },
    );
  } catch (error) {
    logger.error("employee_mongodb_connection_error", {
      error: error.message,
    });
    process.exit(1);
  }
};

connectDB();

const STALE_SESSION_THRESHOLD = 10 * 60 * 1000;

async function cleanStaleSessions() {
  try {
    const cutoff = new Date(Date.now() - STALE_SESSION_THRESHOLD);
    const result = await Employee.updateMany(
      {
        isOnline: true,
        lastSeen: { $lt: cutoff },
      },
      {
        $set: {
          isOnline: false,
          sessionEndedAt: new Date(),
        },
        $unset: {
          currentSessionId: "",
        },
      }
    );

    if (result.modifiedCount > 0) {
      console.log(
        `[SessionCleanup] Marked ${result.modifiedCount} stale sessions offline`
      );
    }
  } catch (error) {
    logger.warn("stale_session_cleanup_failed", { error: error.message });
  }
}

scheduleIsolationForestRetrainer();
scheduleDnaProfileBuilder();

setTimeout(() => {
  void cleanStaleSessions();
  setInterval(() => {
    void cleanStaleSessions();
  }, 5 * 60 * 1000);
}, 5000);

// Retention cleanup (evidence + tmp)
schedule("15 3 * * *", async () => {
  try {
    const now = new Date();
    const expired = await EvidenceArtifact.find({
      retentionDeleteAt: { $lt: now },
    }).lean();
    for (const art of expired) {
      if (art.storagePath && fs.existsSync(art.storagePath)) {
        fs.unlinkSync(art.storagePath);
      }
    }
    await EvidenceArtifact.deleteMany({ retentionDeleteAt: { $lt: now } });

    const tmpDir = join(process.cwd(), "uploads", "tmp");
    if (fs.existsSync(tmpDir)) {
      const files = fs.readdirSync(tmpDir);
      files.forEach((f) => {
        const p = join(tmpDir, f);
        const stat = fs.statSync(p);
        if (Date.now() - stat.mtimeMs > 30 * 60 * 1000) {
          fs.unlinkSync(p);
        }
      });
    }
  } catch {
    // ignore retention failures
  }
});

// Daily automation summary request
schedule("30 3 * * *", async () => {
  try {
    await global.workflowService?.emit("daily.summary.requested", {
      orgId: "default",
    });
  } catch {
    // non-fatal
  }
});

// 30-minute behavioral summary request for downstream AI narration
schedule("*/30 * * * *", async () => {
  try {
    await global.workflowService?.emit("behavior.summary.requested", {
      orgId: "default",
      requestedAt: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }
});

// 15-minute predictive risk forecasting
schedule("*/15 * * * *", async () => {
  try {
    await global.workflowService?.emit("risk.forecast.requested", {
      requestedAt: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }
});

// 10-minute anomaly clustering sweep
schedule("*/10 * * * *", async () => {
  try {
    await global.workflowService?.emit("anomaly.cluster.requested", {
      requestedAt: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }
});

// Socket.IO for real-time employee updates
io.on("connection", (socket) => {
  socket.on("join-employee-room", (employeeId) => {
    socket.join(`employee-${employeeId}`);
  });

  socket.on("employee-status", (data) => {
    socket.to(`employee-${data.employeeId}`).emit("status-update", data);
  });

  socket.on("disconnect", () => {});
});

app.set("io", io);

app.use("/api/auth", authRoutes);
app.use("/api/employee", employeeRoutes);
app.use("/api/tracking", trackingRoutes);
app.use("/api/internal/session", internalSessionRoutes);
app.use("/api/consent", consentRoutes);
app.use("/api/artifacts", artifactRoutes);
app.use("/api/analysis", artifactRoutes);
app.use("/api/screencap", artifactRoutes);
app.use("/api/automation", automationRoutes);
app.use("/api", securityRoutes);
app.use(
  "/api/inngest",
  serve({
    client: inngest,
    functions: allFunctions,
  }),
);

app.get("/health", (req, res) => {
  res.status(200).json({
    service: "AdminView Employee Backend",
    status: "OK",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    version: process.env.npm_package_version || "1.0.0",
  });
});

app.get("/health/kafka", async (req, res) => {
  try {
    const isAvailable = await global.modelService.isModelAvailable();
    res.status(200).json({
      service: "Kafka Connectivity",
      status: isAvailable ? "OK" : "DOWN",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(503).json({
      service: "Kafka Connectivity",
      status: "DOWN",
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

app.get("/api", (req, res) => {
  res.json({
    service: "AdminView Employee Backend",
    version: "1.0.0",
    description:
      "Backend for employee tracking, authentication, and safe parameter display",
    endpoints: {
      authentication: {
        "POST /api/auth/employee/login": "Employee login",
        "GET /api/auth/verify": "Verify employee token",
        "POST /api/auth/register/employee": "Register new employee (demo)",
      },
      employee: {
        "GET /api/employee/dashboard":
          "Employee dashboard (safe parameters only)",
        "GET /api/employee/parameters/history": "Safe parameter history",
        "GET /api/employee/profile": "Employee profile",
        "GET /api/employee/wellness": "Wellness tips and recommendations",
        "PATCH /api/employee/preferences": "Update employee preferences",
        "GET /api/employee/session/current": "Get current session info",
      },
      tracking: {
        "POST /api/tracking/submit":
          "Submit behavioral data (every 10 seconds)",
        "POST /api/tracking/screenshot": "Upload screenshot",
        "POST /api/tracking/session/start": "Start monitoring session",
        "POST /api/tracking/session/end": "End monitoring session",
        "POST /api/tracking/heartbeat": "Keepalive ping",
      },
    },
    features: [
      "25 Behavioral Parameter Tracking",
      "Safe Parameter Display for Employees",
      "Real-time ML Model Integration",
      "WebSocket Real-time Updates",
      "Privacy-First Architecture",
      "Automated ITS Score Calculation",
    ],
  });
});

app.use((err, req, res, next) => {
  logger.error("employee_backend_request_error", {
    error: err.message,
    path: req.originalUrl,
    method: req.method,
  });
  const isDevelopment = process.env.NODE_ENV === "development";
  res.status(err.status || 500).json({
    error: "Employee Backend Error",
    message: isDevelopment ? err.message : "Something went wrong",
    ...(isDevelopment && { stack: err.stack }),
  });
});

app.use("*", (req, res) => {
  res.status(404).json({
    error: "Endpoint not found",
    message: `${req.method} ${req.originalUrl} not found`,
    availableEndpoints: "/api for documentation",
  });
});

process.on("SIGTERM", () => {
  server.close(() => {
    connection.close(false, () => {
      process.exit(0);
    });
  });
});

const PORT = process.env.PORT || 5000;
server.on("error", (error) => {
  if (error?.code === "EADDRINUSE") {
    logger.error("employee_backend_port_in_use", {
      port: Number(PORT),
      error: error.message,
    });
    console.error(
      `[employee-backend] Port ${PORT} is already in use. Stop the existing backend process before running npm run start:all again.`,
    );
    process.exit(1);
  }

  throw error;
});

server.listen(PORT, () => {
  console.log(`Employee Backend: http://localhost:${PORT}`);
  console.log(`Employee Health: http://localhost:${PORT}/health`);
  logger.info("employee_backend_started", {
    port: Number(PORT),
    env: process.env.NODE_ENV || "development",
  });
});
export default { io, server };
