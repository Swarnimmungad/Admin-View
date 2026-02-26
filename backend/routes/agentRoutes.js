import express from "express";
import crypto from "crypto";
import employee from "../middleware/auth.js";
import { secureLogin } from "../services/agentAuthService.js";
import ConsentService from "../services/ConsentService.js";
import AgentTelemetry from "../models/AgentTelemetry.js";
import Employee from "../models/Employee.js";

const router = express.Router();
const { employeeAuth } = employee;
const consentService = new ConsentService();

const piiRegex = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const credentialRegex =
  /\b(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s]+/gi;
const codeRegex = /(function\s+\w+|class\s+\w+|const\s+\w+\s*=|import\s+.+from)/i;

const sha256 = (value = "") =>
  crypto.createHash("sha256").update(String(value)).digest("hex");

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

const sanitizePayload = (payload = {}) => {
  const next = { ...payload };

  if (next.windowTitle) {
    next.windowTitle = sanitizeWindowTitle(next.windowTitle);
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

router.post("/telemetry", resolveAgentIdentity, verifyAgentSignature, async (req, res) => {
  try {
    const deviceId =
      req.header("X-Device-Id") || req.body?.deviceId || req.employee?.deviceId;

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

    const terminalEvents = docs.filter((doc) =>
      ["terminal_detected", "process_activity"].includes(doc.eventType)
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
          violationType: "terminal_detected",
          count: terminalEvents.length,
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
