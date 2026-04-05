import mongoose from "mongoose";

export function toWorkspaceObjectIds(workspaceIds = []) {
  if (workspaceIds === "ALL") {
    return "ALL";
  }
  return workspaceIds
    .map((id) => {
      try {
        return new mongoose.Types.ObjectId(id);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export async function getAllowedEmployeeIds(Employee, allowedWorkspaceIds, extraFilter = {}) {
  if (allowedWorkspaceIds === "ALL") {
    const docs = await Employee.find(extraFilter).select("employeeId").lean();
    return docs.map((doc) => doc.employeeId);
  }

  const workspaceObjectIds = toWorkspaceObjectIds(allowedWorkspaceIds);
  if (workspaceObjectIds.length === 0) {
    return [];
  }

  const docs = await Employee.find({
    workspaceId: { $in: workspaceObjectIds },
    ...extraFilter,
  })
    .select("employeeId")
    .lean();

  return docs.map((doc) => doc.employeeId);
}

export async function ensureEmployeeWorkspaceAccess(
  Employee,
  employeeId,
  allowedWorkspaceIds,
  extraFilter = {},
) {
  if (allowedWorkspaceIds === "ALL") {
    return Employee.findOne({
      employeeId,
      ...extraFilter,
    });
  }

  const workspaceObjectIds = toWorkspaceObjectIds(allowedWorkspaceIds);
  if (workspaceObjectIds.length === 0) {
    return null;
  }

  return Employee.findOne({
    employeeId,
    workspaceId: { $in: workspaceObjectIds },
    ...extraFilter,
  });
}

export function buildWorkspaceMatch(allowedWorkspaceIds, field = "workspaceId") {
  if (allowedWorkspaceIds === "ALL") {
    return {};
  }
  return {
    [field]: { $in: toWorkspaceObjectIds(allowedWorkspaceIds) },
  };
}

export function buildWorkspaceFilter(req, field = "workspaceId") {
  if (req.allowedWorkspaceIds === "ALL") {
    return {};
  }

  const workspaceObjectIds = toWorkspaceObjectIds(req.allowedWorkspaceIds);
  const clauses = [{ [field]: { $in: workspaceObjectIds } }];

  if (req.admin?.isPrimaryAdmin) {
    clauses.push({ [field]: { $exists: false } }, { [field]: null });
  }

  return clauses.length === 1 ? clauses[0] : { $or: clauses };
}
