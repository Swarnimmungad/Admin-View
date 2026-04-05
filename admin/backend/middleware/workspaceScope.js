import AdminUser from "../models/AdminUser.js";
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

    const admin = await AdminUser.findById(adminId).select(
      "workspaceId role username email status",
    );
    if (!admin) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
      });
    }

    const isSuperAdmin = ["superadmin", "super-admin"].includes(admin.role);
    const isPrimaryAdmin = !String(admin.email || "").toLowerCase().endsWith(
      "@adminview.internal",
    );
    req.admin.isPrimaryAdmin = isPrimaryAdmin;
    if (isSuperAdmin) {
      req.allowedWorkspaceIds = "ALL";
      return next();
    }

    const now = new Date();
    const [permanentWorkspaces, delegatedWorkspaces] = await Promise.all([
      Workspace.find({
        isActive: true,
        adminIds: admin._id,
      })
        .select("_id")
        .lean(),
      DelegatedAccess.find({
        adminId: admin._id,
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
      const existingWorkspace = await Workspace.findOne({
        primaryAdminId: admin._id,
      }).select("_id");

      if (existingWorkspace) {
        await Promise.all([
          Workspace.findByIdAndUpdate(existingWorkspace._id, {
            $addToSet: { adminIds: admin._id },
          }),
          AdminUser.findByIdAndUpdate(admin._id, {
            workspaceId: existingWorkspace._id,
          }),
        ]);
        req.allowedWorkspaceIds = [existingWorkspace._id.toString()];
        return next();
      }

      const newWorkspace = await Workspace.create({
        name: `${admin.username || admin.email}'s Workspace`,
        primaryAdminId: admin._id,
        adminIds: [admin._id],
        isActive: true,
      });

      await AdminUser.findByIdAndUpdate(admin._id, {
        workspaceId: newWorkspace._id,
      });

      req.allowedWorkspaceIds = [newWorkspace._id.toString()];
      return next();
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
