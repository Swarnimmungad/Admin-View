import Role from "../models/Role.js";
import UserRole from "../models/UserRole.js";

export const resolvePermissions = async (admin) => {
  const direct = Array.isArray(admin?.permissions) ? admin.permissions : [];
  const roleLinks = await UserRole.find({ userId: admin?._id })
    .populate("roleId")
    .lean();
  const rolePerms = roleLinks.flatMap(
    (r) => r.roleId?.permissions || []
  );
  return new Set([...direct, ...rolePerms]);
};

const normalize = (perm) => {
  const map = {
    view_cases: "CASE_VIEW",
    manage_cases: "CASE_ACTION",
    view_evidence: "EVIDENCE_VIEW",
    manage_system: "CONFIG_MANAGE",
    view_monitoring: "MONITORING_VIEW",
    manage_users: "USER_MANAGE",
  };
  return map[perm] || perm;
};

export const requirePermission = (permission) => {
  return async (req, res, next) => {
    try {
      const perms = await resolvePermissions(req.admin);
      const required = Array.isArray(permission) ? permission : [permission];
      const normalized = required.map((p) => normalize(p));
      if (
        perms.has("superadmin") ||
        normalized.some((p) => perms.has(p))
      ) {
        return next();
      }
      return res.status(403).json({
        success: false,
        message: "Forbidden",
        required: normalized,
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "RBAC error",
      });
    }
  };
};
