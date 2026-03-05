import express from "express";
import crypto from "crypto";
import pkg from "jsonwebtoken";
import employee from "../middleware/auth.js";
import ConsentService from "../services/ConsentService.js";
import CameraBootstrapToken from "../models/CameraBootstrapToken.js";
import CameraTelemetry from "../models/CameraTelemetry.js";

const router = express.Router();
const { employeeAuth } = employee;
const { sign, verify } = pkg;
const consentService = new ConsentService();

const CAMERA_TOKEN_TTL_SEC = Number(process.env.CAMERA_TOKEN_TTL_SEC || 900);
const CAMERA_TOKEN_ISSUER = "adminview-camera-bootstrap";
const CAMERA_TOPIC = process.env.CAMERA_TELEMETRY_TOPIC || "employee.camera.events";

const sha256 = (value = "") =>
  crypto.createHash("sha256").update(String(value)).digest("hex");

const getJwtSecret = () => process.env.JWT_SECRET || "";

const buildCameraClaims = (employeeRecord, deviceId = "") => ({
  id: employeeRecord._id.toString(),
  employeeId: employeeRecord.employeeId,
  orgId: employeeRecord.orgId || "default",
  role: "employee",
  tokenUse: "camera_access",
  deviceId,
});

const signCameraToken = (claims) =>
  sign(claims, getJwtSecret(), {
    expiresIn: `${Math.max(60, CAMERA_TOKEN_TTL_SEC)}s`,
    issuer: CAMERA_TOKEN_ISSUER,
  });

const parseBearer = (headerValue = "") => {
  if (!headerValue.startsWith("Bearer ")) return "";
  return headerValue.slice("Bearer ".length).trim();
};

router.post("/bootstrap", employeeAuth, async (req, res) => {
  try {
    if (!getJwtSecret()) {
      return res.status(500).json({
        success: false,
        code: "CAMERA_JWT_MISCONFIGURED",
        message: "JWT secret is not configured",
      });
    }
    const deviceId = req.body?.deviceId || req.header("X-Device-Id") || req.employee?.deviceId || "";
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        code: "DEVICE_ID_REQUIRED",
        message: "deviceId is required",
      });
    }
    const consent = await consentService.getConsent({
      orgId: req.employee?.orgId || "default",
      userId: req.employee?.employeeId,
      deviceId,
    });
    if (!consent?.consentEnabled || !consent?.scopes?.webcam) {
      return res.status(403).json({
        success: false,
        code: "CAMERA_CONSENT_REQUIRED",
        message: "Camera monitoring consent is required",
      });
    }

    const employeeId = req.employee.employeeId;
    const cached = await CameraBootstrapToken.findOne({
      employeeId,
      deviceId,
      expiresAt: { $gt: new Date() },
    })
      .sort({ expiresAt: -1 })
      .lean();

    if (cached?.cameraToken) {
      const ttlSec = Math.max(1, Math.floor((new Date(cached.expiresAt).getTime() - Date.now()) / 1000));
      return res.json({
        success: true,
        camera_token: cached.cameraToken,
        expires_in_sec: ttlSec,
        employeeId,
        deviceId,
        issued_from_cache: true,
      });
    }

    const claims = buildCameraClaims(req.employee, deviceId);
    const cameraToken = signCameraToken(claims);
    const expiresAt = new Date(Date.now() + CAMERA_TOKEN_TTL_SEC * 1000);
    await CameraBootstrapToken.create({
      employeeId,
      deviceId,
      cameraToken,
      tokenHash: sha256(cameraToken),
      expiresAt,
    });

    return res.json({
      success: true,
      camera_token: cameraToken,
      expires_in_sec: CAMERA_TOKEN_TTL_SEC,
      employeeId,
      deviceId,
      issued_from_cache: false,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      code: "CAMERA_BOOTSTRAP_FAILED",
      message: "Camera bootstrap failed",
      error: error?.message || "unknown",
    });
  }
});

router.post("/telemetry", async (req, res) => {
  try {
    const token = parseBearer(req.header("Authorization") || "");
    if (!token) {
      return res.status(401).json({
        success: false,
        code: "NO_CAMERA_TOKEN",
        message: "Camera token required",
      });
    }
    if (!getJwtSecret()) {
      return res.status(500).json({
        success: false,
        code: "CAMERA_JWT_MISCONFIGURED",
      });
    }

    const decoded = verify(token, getJwtSecret(), { issuer: CAMERA_TOKEN_ISSUER });
    if (decoded?.tokenUse !== "camera_access") {
      return res.status(401).json({
        success: false,
        code: "INVALID_CAMERA_TOKEN",
      });
    }

    const employeeId = decoded.employeeId;
    const deviceId = req.body?.deviceId || decoded.deviceId || req.header("X-Device-Id") || "";
    if (!employeeId || !deviceId) {
      return res.status(400).json({
        success: false,
        code: "INVALID_IDENTITY",
        message: "employeeId/deviceId missing",
      });
    }

    const consent = await consentService.getConsent({
      orgId: decoded.orgId || "default",
      userId: employeeId,
      deviceId,
    });
    if (!consent?.consentEnabled || !consent?.scopes?.webcam) {
      return res.status(403).json({
        success: false,
        code: "CONSENT_REVOKED",
        message: "Camera consent revoked",
      });
    }

    const payload = {
      face_count: Number(req.body?.face_count || 0),
      phone_detected: Boolean(req.body?.phone_detected),
      phone_confidence: Number(req.body?.phone_confidence || 0),
      head_pose: {
        yaw: Number(req.body?.head_pose?.yaw || 0),
        pitch: Number(req.body?.head_pose?.pitch || 0),
        roll: Number(req.body?.head_pose?.roll || 0),
      },
      eye_gaze: String(req.body?.eye_gaze || "center"),
      motion_level: Number(req.body?.motion_level || 0),
      event_type: "camera_risk",
      ts: req.body?.ts || new Date().toISOString(),
    };

    const doc = await CameraTelemetry.create({
      employeeId,
      deviceId,
      sessionId: req.body?.sessionId || "",
      source: "camera-service",
      timestamp: payload.ts ? new Date(payload.ts) : new Date(),
      payload,
    });

    try {
      await global.adminKafkaService.publishActivity(
        {
          type: "camera_telemetry",
          employeeId,
          deviceId,
          payload,
          timestamp: new Date().toISOString(),
        },
        CAMERA_TOPIC
      );
    } catch (error) {
      console.warn(
        JSON.stringify({
          level: "warn",
          service: "employee-backend",
          event: "camera_telemetry_kafka_failed",
          employeeId,
          deviceId,
          error: error?.message || "unknown",
        })
      );
    }

    return res.json({
      success: true,
      id: doc._id.toString(),
      accepted: true,
    });
  } catch (error) {
    if (error?.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        code: "CAMERA_TOKEN_EXPIRED",
        message: "Camera token expired",
      });
    }
    if (error?.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        code: "INVALID_CAMERA_TOKEN",
        message: "Invalid camera token",
      });
    }
    return res.status(500).json({
      success: false,
      code: "CAMERA_TELEMETRY_FAILED",
      message: "Camera telemetry failed",
      error: error?.message || "unknown",
    });
  }
});

export default router;
