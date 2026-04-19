import express from "express";
import crypto from "crypto";
import pkg from "jsonwebtoken";
import employee from "../middleware/auth.js";
import { secureLogin } from "../services/agentAuthService.js";
import ConsentService from "../services/ConsentService.js";
import AgentTelemetry from "../models/AgentTelemetry.js";
import AgentBootstrapToken from "../models/AgentBootstrapToken.js";
import Employee from "../models/Employee.js";
import Session from "../models/Session.js";
import { getVisibleParameters } from "../services/visibleParamsService.js";

const router = express.Router();
const { employeeAuth } = employee;
const { sign, verify } = pkg;
const consentService = new ConsentService();
const AGENT_TOKEN_TTL_SEC = Number(process.env.AGENT_TOKEN_TTL_SEC || 900);
const AGENT_REFRESH_TTL_SEC = Number(process.env.AGENT_REFRESH_TTL_SEC || 86400);
const AGENT_BOOTSTRAP_WINDOW_SEC = Number(process.env.AGENT_BOOTSTRAP_WINDOW_SEC || 60);
const AGENT_BOOTSTRAP_MAX_NEW_TOKENS = Number(
  process.env.AGENT_BOOTSTRAP_MAX_NEW_TOKENS || 10
);
const AGENT_TOKEN_ISSUER = "adminview-agent-bootstrap";
const bootstrapRateMap = new Map();

const piiRegex = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const credentialRegex =
  /\b(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s]+/gi;
const codeRegex = /(function\s+\w+|class\s+\w+|const\s+\w+\s*=|import\s+.+from)/i;

const sha256 = (value = "") =>
  crypto.createHash("sha256").update(String(value)).digest("hex");

const rateLimitBootstrap = (key) => {
  const now = Date.now();
  const windowMs = AGENT_BOOTSTRAP_WINDOW_SEC * 1000;
  const current = bootstrapRateMap.get(key);
  if (!current || now - current.windowStart > windowMs) {
    bootstrapRateMap.set(key, { count: 1, windowStart: now });
    return { limited: false, retryAfterSec: 0 };
  }
  current.count += 1;
  bootstrapRateMap.set(key, current);
  if (current.count <= AGENT_BOOTSTRAP_MAX_NEW_TOKENS) {
    return { limited: false, retryAfterSec: 0 };
  }
  const retryAfterSec = Math.max(1, Math.ceil((current.windowStart + windowMs - now) / 1000));
  return { limited: true, retryAfterSec };
};

const redactPreview = (text = "") => {
  if (!text) return "";
  const preview = String(text).slice(0, 20);
  return preview.replace(/[A-Za-z0-9]/g, "*");
};

const classifyClipboard = (text = "") => {
  const value = String(text || "");
  if (!value) return "normal";
  if (credentialRegex.test(value)) return "credential";
  if (piiRegex.test(value)) return "pii";
  if (codeRegex.test(value)) return "code";
  return "normal";
};

const sanitizeWindowTitle = (title = "") =>
  String(title)
    .replace(piiRegex, "[email]")
    .replace(/\b\d{6,}\b/g, "[number]")
    .replace(/[A-Za-z0-9-_]{20,}/g, "[token]");

const sanitizeCommandPreview = (value = "") =>
  String(value)
    .replace(piiRegex, "[email]")
    .replace(/\b\d{6,}\b/g, "[number]")
    .replace(/[A-Za-z0-9-_]{20,}/g, "[token]")
    .slice(0, 240);

const sanitizePayload = (payload = {}) => {
  const next = { ...payload };

  if (next.windowTitle) {
    next.windowTitle = sanitizeWindowTitle(next.windowTitle);
  }

  if (next.command_preview) {
    next.command_preview = sanitizeCommandPreview(next.command_preview);
  }

  if (next.filePath) {
    next.path_hash = sha256(next.filePath);
    delete next.filePath;
  }

  if (next.clipboard?.text) {
    const text = String(next.clipboard.text);
    next.clipboard = {
      hash: sha256(text),
      length: text.length,
      redacted_preview: redactPreview(text),
      classification: next.clipboard.classification || classifyClipboard(text),
    };
  }

  return next;
};

const nowEpoch = () => Math.floor(Date.now() / 1000);

const getAgentJwtSecret = () => process.env.JWT_SECRET || "";

const buildAgentClaims = (employeeRecord, deviceId = "") => ({
  id: employeeRecord._id.toString(),
  employeeId: employeeRecord.employeeId,
  orgId: employeeRecord.orgId || "default",
  department: employeeRecord.department || "",
  role: "employee",
  tokenUse: "agent_access",
  deviceId: deviceId || employeeRecord.deviceId || "",
});

const signAgentToken = (claims, ttlSec) =>
  sign(claims, getAgentJwtSecret(), {
    expiresIn: `${Math.max(60, ttlSec)}s`,
    issuer: AGENT_TOKEN_ISSUER,
  });

const signRefreshToken = (claims, ttlSec) =>
  sign({ ...claims, tokenUse: "agent_refresh" }, getAgentJwtSecret(), {
    expiresIn: `${Math.max(300, ttlSec)}s`,
    issuer: AGENT_TOKEN_ISSUER,
  });

const parseBearerToken = (req) => {
  const raw = req.header("Authorization") || "";
  if (!raw.startsWith("Bearer ")) return "";
  return raw.slice("Bearer ".length).trim();
};

const decodeRefreshToken = (token) =>
  verify(token, getAgentJwtSecret(), { issuer: AGENT_TOKEN_ISSUER });

router.use((req, res, next) => {
  if (
    process.env.NODE_ENV !== "development" ||
    !["/bootstrap", "/telemetry"].includes(req.path)
  ) {
    return next();
  }
  const startedAt = Date.now();
  const authHeaderPresent = Boolean(req.header("Authorization"));
  const requestedDeviceId = req.header("X-Device-Id") || req.body?.deviceId || "";
  res.on("finish", () => {
    console.info(
      JSON.stringify({
        level: "info",
        service: "employee-backend",
        event: "agent_route_debug",
        method: req.method,
        url: req.originalUrl,
        deviceId: requestedDeviceId,
        employeeId: req.employee?.employeeId || req.body?.employeeId || "",
        authHeaderPresent,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      })
    );
  });
  return next();
});

const verifyAgentSignature = (req, res, next) => {
  const secret = process.env.AGENT_SHARED_SECRET || "";
  if (!secret) return next();

  const signature = req.header("X-Agent-Signature");
  if (!signature) {
    return res.status(401).json({
      success: false,
      code: "AGENT_SIGNATURE_REQUIRED",
    });
  }

  const payload = JSON.stringify(req.body || {});
  const expected = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  if (expected !== signature) {
    return res.status(401).json({
      success: false,
      code: "AGENT_SIGNATURE_INVALID",
    });
  }

  return next();
};

const buildPolicy = async ({ employee, deviceId }) => {
  const consent = await consentService.getConsent({
    orgId: employee?.orgId || "default",
    userId: employee?.employeeId,
    deviceId,
  });
  const config =
    global.configStore?.get({
      orgId: employee?.orgId || "default",
      groupId: employee?.department || null,
      userId: employee?.employeeId || null,
    }) || {};
  const visible = await getVisibleParameters(employee?.employeeId, employee?.role);
  const session = await Session.findOne({
    employeeId: employee?.employeeId,
    status: "active",
  })
    .sort({ startTime: -1 })
    .select("sessionId status lastHeartbeat")
    .lean();

  const heartbeatMs = session?.lastHeartbeat
    ? Date.now() - new Date(session.lastHeartbeat).getTime()
    : Number.POSITIVE_INFINITY;
  const trackingActive = session?.status === "active" && heartbeatMs <= 15000;
  const sessionActive = session?.status === "active";
  const fileMonitoring = config?.file_monitoring || {};

  return {
    consentEnabled: Boolean(consent?.consentEnabled),
    scopes: consent?.scopes || { screenshots: false, webcam: false },
    session_active: Boolean(sessionActive),
    tracking_active: Boolean(trackingActive),
    sessionId: session?.sessionId || "",
    require_camera: Boolean(consent?.scopes?.webcam),
    allowed_signals: (visible || [])
      .filter((item) => item?.enabled !== false)
      .map((item) => item.key)
      .filter(Boolean),
    visible_parameters: (visible || [])
      .filter((item) => item?.enabled !== false)
      .map((item) => ({
        key: item.key,
        label: item.label || item.key,
        group: item.group || "behavior",
      })),
    file_monitoring: {
      enabled: fileMonitoring.enabled !== false,
      poll_interval_sec: Number(fileMonitoring.poll_interval_sec || 5),
      watched_paths: Array.isArray(fileMonitoring.watched_paths)
        ? fileMonitoring.watched_paths.filter(Boolean)
        : [],
      sensitive_keywords: Array.isArray(fileMonitoring.sensitive_keywords)
        ? fileMonitoring.sensitive_keywords.filter(Boolean)
        : [],
      suspicious_extensions: Array.isArray(fileMonitoring.suspicious_extensions)
        ? fileMonitoring.suspicious_extensions.filter(Boolean)
        : [],
      email_on_sensitive_open: fileMonitoring.email_on_sensitive_open !== false,
      email_on_sensitive_close: fileMonitoring.email_on_sensitive_close !== false,
    },
    timestamp: new Date().toISOString(),
  };
};

const resolveAgentIdentity = async (req, res, next) => {
  const authHeader = req.header("Authorization");
  if (authHeader) {
    return employeeAuth(req, res, next);
  }

  const secret = process.env.AGENT_SHARED_SECRET || "";
  if (!secret) {
    return res.status(401).json({
      success: false,
      code: "AUTH_REQUIRED",
      message: "Agent JWT required when AGENT_SHARED_SECRET is not configured",
    });
  }

  const employeeId = req.body?.employeeId || req.body?.userId;
  if (!employeeId) {
    return res.status(400).json({
      success: false,
      code: "EMPLOYEE_ID_REQUIRED",
    });
  }

  const employeeRecord = await Employee.findOne({ employeeId }).lean();
  if (!employeeRecord) {
    return res.status(404).json({
      success: false,
      code: "EMPLOYEE_NOT_FOUND",
    });
  }

  req.employee = {
    employeeId: employeeRecord.employeeId,
    orgId: employeeRecord.orgId || "default",
    department: employeeRecord.department || "",
    deviceId: employeeRecord.deviceId || req.body?.deviceId || "",
  };
  return next();
};

router.post("/secure-login", secureLogin);

router.post("/bootstrap", employeeAuth, async (req, res) => {
  try {
    if (!getAgentJwtSecret()) {
      return res.status(500).json({
        success: false,
        code: "AGENT_JWT_MISCONFIGURED",
        error: "JWT secret is not configured",
        debug: "Set JWT_SECRET in backend environment",
      });
    }
    if (!req.header("Authorization")) {
      return res.status(401).json({
        success: false,
        code: "AUTH_HEADER_REQUIRED",
        error: "Missing Authorization header",
        debug: "Provide employee JWT in Authorization header",
      });
    }
    const deviceId =
      req.header("X-Device-Id") || req.body?.deviceId || req.employee?.deviceId || "";
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        code: "DEVICE_ID_REQUIRED",
        error: "Missing deviceId",
        debug: "Provide deviceId in request body or X-Device-Id header",
      });
    }
    const employeeId = req.employee.employeeId;
    const cacheKey = `${employeeId}:${deviceId}`;

    const claims = buildAgentClaims(req.employee, deviceId);
    const policy = await buildPolicy({ employee: req.employee, deviceId });
    if (!policy?.consentEnabled) {
      return res.status(403).json({
        success: false,
        code: "CONSENT_REQUIRED",
        message: "Consent must be enabled before agent bootstrap",
        debug: { employeeId, deviceId, consentEnabled: false },
      });
    }

    const now = new Date();
    const cached = await AgentBootstrapToken.findOne({
      employeeId,
      deviceId,
      expiresAt: { $gt: now },
    })
      .sort({ expiresAt: -1 })
      .lean();
    if (cached?.agentToken) {
      const ttlSec = Math.max(1, Math.floor((new Date(cached.expiresAt).getTime() - Date.now()) / 1000));
      console.info(
        JSON.stringify({
          level: "info",
          service: "employee-backend",
          event: "agent_bootstrap_cache_hit",
          employeeId,
          deviceId,
        })
      );
      return res.json({
        success: true,
        agent_token: cached.agentToken,
        agent_refresh_token: "",
        expires_in_sec: ttlSec,
        issued_at_epoch: nowEpoch(),
        employeeId,
        deviceId,
        issued_from_cache: true,
        device_policy: policy,
        debug: { employeeId, deviceId, cache: true },
      });
    }

    const rate = rateLimitBootstrap(cacheKey);
    if (rate.limited) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      console.warn(
        JSON.stringify({
          level: "warn",
          service: "employee-backend",
          event: "agent_bootstrap_rate_limited",
          key: cacheKey,
          retryAfterSec: rate.retryAfterSec,
        })
      );
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message: "Too many bootstrap attempts",
        debug: { retryAfterSec: rate.retryAfterSec, key: cacheKey },
      });
    }

    const agent_token = signAgentToken(claims, AGENT_TOKEN_TTL_SEC);
    const agent_refresh_token = signRefreshToken(claims, AGENT_REFRESH_TTL_SEC);
    const expiresAt = new Date(Date.now() + AGENT_TOKEN_TTL_SEC * 1000);
    await AgentBootstrapToken.create({
      employeeId,
      deviceId,
      agentToken: agent_token,
      tokenHash: sha256(agent_token),
      expiresAt,
    });
    console.info(
      JSON.stringify({
        level: "info",
        service: "employee-backend",
        event: "agent_bootstrap_token_issued",
        employeeId,
        deviceId,
      })
    );

    return res.json({
      success: true,
      agent_token,
      agent_refresh_token,
      expires_in_sec: AGENT_TOKEN_TTL_SEC,
      issued_at_epoch: nowEpoch(),
      employeeId,
      deviceId,
      issued_from_cache: false,
      device_policy: policy,
      debug: { employeeId, deviceId, cache: false },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "error",
        service: "employee-backend",
        event: "agent_bootstrap_failed",
        message: error?.message || "unknown",
        stack: process.env.NODE_ENV === "development" ? error?.stack : undefined,
      })
    );
    return res.status(500).json({
      success: false,
      code: "AGENT_BOOTSTRAP_FAILED",
      message: "Agent bootstrap failed",
      error: error?.message || "unknown",
      debug: "See server logs for details",
    });
  }
});

router.post("/refresh", async (req, res) => {
  try {
    if (!getAgentJwtSecret()) {
      return res.status(500).json({
        success: false,
        code: "AGENT_JWT_MISCONFIGURED",
      });
    }
    const refreshToken = req.body?.agent_refresh_token || parseBearerToken(req);
    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        code: "REFRESH_TOKEN_REQUIRED",
      });
    }

    const decoded = decodeRefreshToken(refreshToken);
    if (decoded?.tokenUse !== "agent_refresh") {
      return res.status(401).json({
        success: false,
        code: "INVALID_REFRESH_TOKEN",
      });
    }

    const employeeRecord = await Employee.findById(decoded.id).lean();
    if (!employeeRecord || employeeRecord.isActive === false) {
      return res.status(401).json({
        success: false,
        code: "INVALID_EMPLOYEE",
      });
    }

    const claims = buildAgentClaims(employeeRecord, decoded.deviceId || "");
    const agent_token = signAgentToken(claims, AGENT_TOKEN_TTL_SEC);

    return res.json({
      success: true,
      agent_token,
      expires_in_sec: AGENT_TOKEN_TTL_SEC,
      employeeId: employeeRecord.employeeId,
    });
  } catch {
    return res.status(401).json({
      success: false,
      code: "REFRESH_FAILED",
      message: "Refresh token invalid or expired",
    });
  }
});

router.get("/policy", employeeAuth, async (req, res) => {
  try {
    const deviceId =
      req.header("X-Device-Id") || req.query?.deviceId || req.employee?.deviceId || "";
    const policy = await buildPolicy({ employee: req.employee, deviceId });
    return res.json({
      success: true,
      employeeId: req.employee.employeeId,
      deviceId,
      ...policy,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      code: "AGENT_POLICY_FAILED",
      message: "Failed to resolve agent policy",
    });
  }
});

router.post("/heartbeat", resolveAgentIdentity, async (req, res) => {
  try {
    const deviceId =
      req.header("X-Device-Id") || req.body?.deviceId || req.employee?.deviceId || "";
    const { sessionId, agentIp, agentPort } = req.body || {};
    const consent = await consentService.getConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
    });
    if (!consent?.consentEnabled) {
      return res.status(403).json({
        success: false,
        code: "CONSENT_REVOKED",
        message: "Consent revoked",
      });
    }
    if (sessionId) {
      await Session.findOneAndUpdate(
        { employeeId: req.employee.employeeId, sessionId, status: "active" },
        {
          $set: {
            agentIp: agentIp || null,
            agentPort: Number(agentPort) || 17777,
            agentLastSeen: new Date(),
          },
        }
      );
    }
    return res.json({
      success: true,
      employeeId: req.employee?.employeeId,
      deviceId,
      ts: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      code: "AGENT_HEARTBEAT_ERROR",
      message: "Agent heartbeat failed",
    });
  }
});

router.post("/telemetry", resolveAgentIdentity, verifyAgentSignature, async (req, res) => {
  try {
    const deviceId =
      req.header("X-Device-Id") || req.body?.deviceId || req.employee?.deviceId;
    const { agentIp, agentPort } = req.body || {};

    const consent = await consentService.getConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
    });
    const session = await Session.findOne({
      employeeId: req.employee.employeeId,
      status: "active",
    })
      .sort({ startTime: -1 })
      .select("sessionId status lastHeartbeat")
      .lean();
    const heartbeatMs = session?.lastHeartbeat
      ? Date.now() - new Date(session.lastHeartbeat).getTime()
      : Number.POSITIVE_INFINITY;
    const trackingActive = session?.status === "active" && heartbeatMs <= 15000;

    if (!consent?.consentEnabled) {
      return res.status(403).json({
        success: false,
        code: "CONSENT_REVOKED",
        message: "Consent revoked",
      });
    }
    if (!trackingActive) {
      return res.status(403).json({
        success: false,
        code: "MONITORING_INACTIVE",
        message: "Monitoring inactive",
      });
    }

    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    if (!events.length) {
      return res.status(400).json({
        success: false,
        code: "EMPTY_TELEMETRY",
        message: "No agent events in payload",
      });
    }

    const docs = events.map((event) => ({
      employeeId: req.employee.employeeId,
      sessionId: req.body?.sessionId || "",
      deviceId: deviceId || "",
      eventType: event?.eventType || "agent_event",
      source: event?.source || "desktop-agent",
      timestamp: event?.timestamp ? new Date(event.timestamp) : new Date(),
      payload: sanitizePayload(event?.payload || {}),
    }));

    await AgentTelemetry.insertMany(docs, { ordered: false });

    if (req.body?.sessionId) {
      await Session.findOneAndUpdate(
        {
          employeeId: req.employee.employeeId,
          sessionId: req.body.sessionId,
          status: "active",
        },
        {
          $set: {
            agentIp: agentIp || null,
            agentPort: Number(agentPort) || 17777,
            agentLastSeen: new Date(),
          },
        }
      );
    }

    const terminalEvents = docs.filter((doc) =>
      [
        "terminal_detected",
        "process_activity",
        "terminal_command_detected",
        "terminal_command_blocked",
      ].includes(doc.eventType)
    );
    const criticalEvents = docs.filter((doc) =>
      ["usb_activity", "screen_recording_detected", "compression_tool_detected"].includes(
        doc.eventType
      )
    );

    if (global.workflowService) {
      if (terminalEvents.length > 0) {
        await global.workflowService.emit("policy.violation.detected", {
          orgId: req.employee?.orgId || "default",
          employeeId: req.employee.employeeId,
          sessionId: req.body?.sessionId || "",
          source: "desktop-agent",
          violationType: terminalEvents.some((event) => event?.eventType === "terminal_command_blocked")
            ? "terminal_command_blocked"
            : "terminal_detected",
          count: terminalEvents.length,
          commandPreview:
            terminalEvents.find((event) => event?.payload?.command_preview)?.payload?.command_preview || "",
          timestamp: new Date().toISOString(),
        });
      }
      if (criticalEvents.length > 0) {
        await global.workflowService.emit("behavior.metrics.ingested", {
          orgId: req.employee?.orgId || "default",
          employeeId: req.employee.employeeId,
          sessionId: req.body?.sessionId || "",
          source: "desktop-agent",
          criticalEvents: criticalEvents.map((event) => event.eventType),
        });
      }
    }

    try {
      await global.adminKafkaService.publishActivity(
        {
          type: "agent_telemetry",
          employeeId: req.employee.employeeId,
          sessionId: req.body?.sessionId || "",
          events: docs,
          capabilities: req.body?.capabilities || {},
          aggregates: req.body?.aggregates || {},
          timestamp: new Date().toISOString(),
        },
        process.env.AGENT_TELEMETRY_TOPIC || "employee.security.events"
      );
    } catch (error) {
      console.warn(
        JSON.stringify({
          level: "warn",
          message: "agent_telemetry_kafka_failed",
          employeeId: req.employee.employeeId,
          error: error?.message || "unknown",
        })
      );
    }

    return res.json({
      success: true,
      accepted: docs.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      code: "AGENT_TELEMETRY_ERROR",
      message: "Agent telemetry ingest failed",
    });
  }
});

export default router;
