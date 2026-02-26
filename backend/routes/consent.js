import { Router } from "express";
import employee from "../middleware/auth.js";
import ConsentService from "../services/ConsentService.js";
import AuditService from "../services/AuditService.js";
import SecurityKeyService from "../services/SecurityKeyService.js";
import SecurityKeyAudit from "../models/SecurityKeyAudit.js";

const router = Router();
const { employeeAuth } = employee;
const consentService = new ConsentService();
const auditService = new AuditService();
const securityKeyService = new SecurityKeyService();

router.get("/status", employeeAuth, async (req, res) => {
  try {
    const deviceId =
      req.query.deviceId || req.header("X-Device-Id") || req.employee?.deviceId;
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        message: "Device ID required",
      });
    }
    const config = global.configStore?.get({
      orgId: req.employee?.orgId,
      groupId: req.employee?.department,
      userId: req.employee?.employeeId,
    });
    const consent = await consentService.getConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
    });
    res.json({
      success: true,
      policyVersion: config?.consent?.policyVersion,
      consentRequired: config?.consent?.consent_required_for_login !== false,
      consentEnabled: !!consent?.consentEnabled,
      consent: !!consent?.consentEnabled,
      scopes: consent?.scopes || { screenshots: false, webcam: false },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Consent status failed" });
  }
});

router.post("/enable", employeeAuth, async (req, res) => {
  try {
    const { deviceId, scopes, policyVersion } = req.body;
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        message: "Device ID required",
      });
    }
    const config = global.configStore?.get({
      orgId: req.employee?.orgId,
      groupId: req.employee?.department,
      userId: req.employee?.employeeId,
    });
    const consent = await consentService.upsertConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
      policyVersion: policyVersion || config?.consent?.policyVersion,
      scopes: scopes || { screenshots: true, webcam: false },
      enabled: true,
      updatedBy: "employee",
    });
    await auditService.log({
      orgId: req.employee?.orgId || "default",
      actorUserId: req.employee?.employeeId,
      actorRole: "employee",
      actionType: "CONSENT_REQUIRED_ACCEPTED",
      targetType: "CONSENT",
      targetId: consent._id.toString(),
      metadata: { policyVersion: consent.consentRequiredPolicyVersion },
    });
    if (global.workflowService) {
      global.workflowService.emit("consent.enabled", {
        orgId: req.employee?.orgId || "default",
        employeeId: req.employee?.employeeId,
        deviceId,
        policyVersion: consent.consentRequiredPolicyVersion,
      });
    }
    res.json({ success: true, consent });
  } catch (error) {
    res.status(500).json({ success: false, message: "Enable consent failed" });
  }
});

router.post("/disable", employeeAuth, async (req, res) => {
  try {
    const { deviceId } = req.body;
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        message: "Device ID required",
      });
    }
    const config = global.configStore?.get({
      orgId: req.employee?.orgId,
      groupId: req.employee?.department,
      userId: req.employee?.employeeId,
    });
    const consent = await consentService.upsertConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
      policyVersion: config?.consent?.policyVersion,
      scopes: { screenshots: false, webcam: false },
      enabled: false,
      updatedBy: "employee",
    });
    await auditService.log({
      orgId: req.employee?.orgId || "default",
      actorUserId: req.employee?.employeeId,
      actorRole: "employee",
      actionType: "CONSENT_DISABLED",
      targetType: "CONSENT",
      targetId: consent._id.toString(),
      metadata: { policyVersion: consent.consentRequiredPolicyVersion },
    });
    securityKeyService.revokeAllForEmployee(req.employee?.employeeId);
    await SecurityKeyAudit.create({
      employeeId: req.employee?.employeeId,
      deviceId,
      action: "REVOKED",
      reason: "consent_disabled",
      metadata: {
        policyVersion: consent.consentRequiredPolicyVersion,
        revokedAt: new Date().toISOString(),
      },
    });
    res.json({ success: true, consent });
  } catch (error) {
    res.status(500).json({ success: false, message: "Disable consent failed" });
  }
});

export default router;
