import ConsentService from "../services/ConsentService.js";
import AuditService from "../services/AuditService.js";

const consentService = new ConsentService();
const auditService = new AuditService();
const lastLogByUserDevice = new Map();

export const consentGuard = async (req, res, next) => {
  try {
    if (!req.employee?.employeeId) {
      return res.status(401).json({
        success: false,
        code: "AUTH_REQUIRED",
      });
    }

    const config = global.configStore?.get({
      orgId: req.employee?.orgId,
      groupId: req.employee?.department,
      userId: req.employee?.employeeId,
    });

    if (!config?.consent?.consent_required_for_login) {
      return next();
    }

    const deviceId =
      req.header("X-Device-Id") ||
      req.query.deviceId ||
      req.body.deviceId ||
      req.employee?.deviceId;

    if (!deviceId) {
      return res.status(400).json({
        success: false,
        code: "DEVICE_ID_REQUIRED",
        message: "Device ID required for consent validation",
      });
    }

    const consent = await consentService.getConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
    });

    const enabled =
      consent?.consentEnabled && consent?.scopes?.screenshots === true;

    if (!enabled) {
      const key = `${req.employee?.employeeId}:${deviceId}`;
      const last = lastLogByUserDevice.get(key) || 0;
      if (Date.now() - last > 5 * 60 * 1000) {
        lastLogByUserDevice.set(key, Date.now());
        await auditService.log({
          orgId: req.employee?.orgId || "default",
          actorUserId: req.employee?.employeeId,
          actorRole: "employee",
          actionType: "LOGIN_BLOCKED_NO_CONSENT",
          targetType: "AUTH",
          targetId: req.employee?.employeeId,
          metadata: {
            ip: req.ip,
            userAgent: req.get("User-Agent"),
            policyVersion: config?.consent?.policyVersion,
          },
        });
      }
      return res.status(403).json({
        success: false,
        code: "CONSENT_REQUIRED",
        message: "Consent is required",
        policyVersion: config?.consent?.policyVersion,
      });
    }

    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Consent check failed",
    });
  }
};
