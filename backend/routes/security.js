import { Router } from "express";
import employee from "../middleware/auth.js";
import ConsentService from "../services/ConsentService.js";
import Session from "../models/Session.js";
import SecurityKeyAudit from "../models/SecurityKeyAudit.js";
import SecurityKeyService from "../services/SecurityKeyService.js";

const router = Router();
const { employeeAuth } = employee;
const consentService = new ConsentService();
const securityKeyService = new SecurityKeyService();
const HEARTBEAT_MAX_MS = Number(process.env.TRACKING_HEARTBEAT_MAX_MS || 15000);

const getMonitoringState = async (req) => {
  const deviceId =
    req.header("X-Device-Id") || req.query.deviceId || req.body?.deviceId || req.employee?.deviceId;

  const session = await Session.findOne({
    employeeId: req.employee.employeeId,
    status: "active",
  })
    .sort({ startTime: -1 })
    .select("sessionId status lastHeartbeat startTime deviceId")
    .lean();

  const consent = await consentService.getConsent({
    orgId: req.employee?.orgId || "default",
    userId: req.employee?.employeeId,
    deviceId,
  });

  const heartbeatMs = session?.lastHeartbeat
    ? Date.now() - new Date(session.lastHeartbeat).getTime()
    : Number.POSITIVE_INFINITY;
  const trackingActive = session?.status === "active" && heartbeatMs <= HEARTBEAT_MAX_MS;
  const sessionActive = session?.status === "active";

  return {
    session,
    consentEnabled: Boolean(consent?.consentEnabled),
    trackingActive,
    sessionActive,
    heartbeatMs: Number.isFinite(heartbeatMs) ? Math.max(0, heartbeatMs) : null,
    deviceId: deviceId || session?.deviceId || req.employee?.deviceId || "",
  };
};

router.get("/monitoring/status", employeeAuth, async (req, res) => {
  try {
    const state = await getMonitoringState(req);
    res.json({
      success: true,
      session_active: state.sessionActive,
      consent: state.consentEnabled,
      tracking_active: state.trackingActive,
      sessionId: state.session?.sessionId || null,
      heartbeat_ms: state.heartbeatMs,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch monitoring status",
    });
  }
});

router.get("/security/decryption-key", employeeAuth, async (req, res) => {
  try {
    const state = await getMonitoringState(req);
    const baseAudit = {
      employeeId: req.employee.employeeId,
      deviceId: state.deviceId,
      sessionId: state.session?.sessionId || "",
    };

    if (!state.consentEnabled || !state.sessionActive || !state.trackingActive) {
      securityKeyService.revokeSessionKey({
        employeeId: req.employee.employeeId,
        deviceId: state.deviceId,
      });
      await SecurityKeyAudit.create({
        ...baseAudit,
        action: "REJECTED",
        reason: "monitoring_inactive",
        metadata: {
          consent: state.consentEnabled,
          session_active: state.sessionActive,
          tracking_active: state.trackingActive,
        },
      });
      return res.status(403).json({
        success: false,
        code: "MONITORING_INACTIVE",
        message: "Decryption key unavailable while monitoring is inactive",
      });
    }

    const issued = securityKeyService.issueSessionKey({
      employeeId: req.employee.employeeId,
      deviceId: state.deviceId,
      policy: "monitoring_active",
      ttlMs: Number(process.env.SECURITY_KEY_TTL_MS || 5 * 60 * 1000),
    });

    await SecurityKeyAudit.create({
      ...baseAudit,
      action: "ISSUED",
      keyId: issued.keyId,
      expiresAt: issued.expiresAt,
      metadata: { policy: issued.policy },
    });

    res.json({
      success: true,
      session_key: issued.sessionKey,
      expiry: issued.expiresAt.toISOString(),
      policy: issued.policy,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to issue decryption key",
    });
  }
});

export default router;
