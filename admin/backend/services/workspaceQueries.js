import mongoose from "mongoose";

export function toWorkspaceObjectIds(workspaceIds = []) {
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
  return {
    [field]: { $in: toWorkspaceObjectIds(allowedWorkspaceIds) },
  };
}
