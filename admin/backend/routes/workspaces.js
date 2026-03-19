import express from "express";
import mongoose from "mongoose";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import Workspace from "../models/Workspace.js";
import AdminUser from "../models/AdminUser.js";

const router = express.Router();

router.get("/api/workspaces/mine", adminAuthMiddleware, async (req, res) => {
  const workspaces = await Workspace.find({
    adminIds: req.admin._id,
    isActive: true,
  })
    .populate("adminIds", "username email")
    .sort({ createdAt: -1 })
    .lean();

  return res.json({
    success: true,
    workspaces,
  });
});

router.post("/api/workspaces", adminAuthMiddleware, async (req, res) => {
  try {
    const { name, description = "" } = req.body || {};
    if (!name || typeof name !== "string") {
      return res.status(400).json({
        success: false,
        error: "Workspace name is required",
      });
    }

    const workspace = await Workspace.create({
      name: name.trim(),
      description: description.trim?.() || "",
      primaryAdminId: req.admin._id,
      adminIds: [req.admin._id],
    });

    if (!req.admin.workspaceId) {
      await AdminUser.updateOne(
        { _id: req.admin._id },
        { $set: { workspaceId: workspace._id } },
      );
    }

    return res.status(201).json({
      success: true,
      workspace,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.patch("/api/workspaces/:workspaceId/admins", adminAuthMiddleware, async (req, res) => {
  try {
    const { workspaceId } = req.params;
    const { adminId, action } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(workspaceId) || !mongoose.Types.ObjectId.isValid(adminId)) {
      return res.status(400).json({
        success: false,
        error: "workspaceId and adminId must be valid ObjectIds",
      });
    }

    if (!["add", "remove"].includes(action)) {
      return res.status(400).json({
        success: false,
        error: "action must be add or remove",
      });
    }

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        error: "Workspace not found",
      });
    }

    if (workspace.primaryAdminId.toString() !== req.admin._id.toString()) {
      return res.status(403).json({
        success: false,
        error: "Only the primary admin can manage workspace admins",
      });
    }

    if (action === "remove" && workspace.primaryAdminId.toString() === adminId) {
      return res.status(400).json({
        success: false,
        error: "Cannot remove the primary admin from adminIds",
      });
    }

    if (action === "add") {
      workspace.adminIds = Array.from(
        new Set([...workspace.adminIds.map((id) => id.toString()), adminId]),
      ).map((id) => new mongoose.Types.ObjectId(id));
    } else {
      workspace.adminIds = workspace.adminIds.filter((id) => id.toString() !== adminId);
    }

    await workspace.save();

    const targetAdmin = await AdminUser.findById(adminId);
    if (targetAdmin && !targetAdmin.workspaceId) {
      targetAdmin.workspaceId = workspace._id;
      await targetAdmin.save();
    }

    return res.json({
      success: true,
      workspace,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

export default router;
