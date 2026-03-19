import Workspace from "../models/Workspace.js";
import DelegatedAccess from "../models/DelegatedAccess.js";

export async function workspaceScope(req, res, next) {
  try {
    const adminId = req.admin?._id;
    if (!adminId) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
      });
    }

    const now = new Date();
    const [permanentWorkspaces, delegatedWorkspaces] = await Promise.all([
      Workspace.find({
        isActive: true,
        adminIds: adminId,
      })
        .select("_id")
        .lean(),
      DelegatedAccess.find({
        adminId,
        isActive: true,
        revokedAt: null,
        expiresAt: { $gt: now },
      })
        .select("workspaceId")
        .lean(),
    ]);

    const allowedWorkspaceIds = Array.from(
      new Set([
        ...permanentWorkspaces.map((workspace) => workspace._id.toString()),
        ...delegatedWorkspaces.map((access) => access.workspaceId?.toString()),
      ].filter(Boolean)),
    );

    if (allowedWorkspaceIds.length === 0) {
      return res.status(403).json({
        success: false,
        error: "No workspace access. Contact your system administrator.",
      });
    }

    req.allowedWorkspaceIds = allowedWorkspaceIds;
    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Failed to resolve workspace scope",
    });
  }
}
