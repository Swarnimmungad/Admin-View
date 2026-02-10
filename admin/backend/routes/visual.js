import express from "express";
import fs from "fs";
import jwt from "jsonwebtoken";
import EvidenceArtifact from "../models/EvidenceArtifact.js";

const router = express.Router();

const requireVisualAuth = (req, res, next) => {
  try {
    const authHeader = req.header("Authorization");
    const bearer = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : null;
    const token = bearer || req.query?.token;
    if (!token) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    jwt.verify(token, process.env.JWT_SECRET || process.env.ADMIN_JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
};

// Serve screenshot files
router.get(
  "/screenshot/:screenshotId",
  requireVisualAuth,
  async (req, res) => {
    try {
      const { screenshotId } = req.params;

      const artifact = await EvidenceArtifact.findOne({
        artifactId: screenshotId,
      }).lean();
      if (!artifact?.storagePath) {
        return res.status(404).json({
          success: false,
          message: "Screenshot not found",
        });
      }
      const screenshotPath = artifact.storagePath;

      if (fs.existsSync(screenshotPath)) {
        res.sendFile(screenshotPath);
      } else {
        // Return placeholder or default image
        res.status(404).json({
          success: false,
          message: "Screenshot not found",
        });
      }
    } catch (error) {
      console.error("Screenshot serve error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to serve screenshot",
      });
    }
  }
);

// Get screenshot metadata
router.get(
  "/screenshot-data/:screenshotId",
  requireVisualAuth,
  async (req, res) => {
    try {
      const { screenshotId } = req.params;

      // This would typically query your database for screenshot metadata
      res.json({
        success: true,
        screenshot: {
          id: screenshotId,
          timestamp: new Date(),
          riskScore: Math.random() * 0.5,
          contentAnalysis: {
            hasText: true,
            hasSensitiveData: false,
            dataTypes: ["application", "browser"],
            confidence: 0.85,
          },
        },
      });
    } catch (error) {
      console.error("Screenshot metadata error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to get screenshot metadata",
      });
    }
  }
);

export default router;
