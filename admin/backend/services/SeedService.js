import Permission from "../models/Permission.js";
import Role from "../models/Role.js";

const defaultPermissions = [
  { key: "CASE_VIEW", description: "View cases and timelines" },
  { key: "CASE_ACTION", description: "Acknowledge/escalate/close cases" },
  { key: "EVIDENCE_VIEW", description: "View evidence artifacts" },
  { key: "CONFIG_MANAGE", description: "Update configurations" },
  { key: "MONITORING_VIEW", description: "View monitoring dashboards" },
  { key: "USER_MANAGE", description: "Manage admin users" },
];

const defaultRoles = [
  {
    name: "superadmin",
    description: "Full access",
    permissions: defaultPermissions.map((p) => p.key),
  },
  {
    name: "analyst",
    description: "View cases and evidence",
    permissions: ["CASE_VIEW", "EVIDENCE_VIEW", "MONITORING_VIEW"],
  },
  {
    name: "manager",
    description: "Manage cases and configs",
    permissions: [
      "CASE_VIEW",
      "CASE_ACTION",
      "EVIDENCE_VIEW",
      "CONFIG_MANAGE",
      "MONITORING_VIEW",
    ],
  },
];

class SeedService {
  async ensureDefaults() {
    for (const perm of defaultPermissions) {
      await Permission.updateOne(
        { key: perm.key },
        { $setOnInsert: perm },
        { upsert: true }
      );
    }
    for (const role of defaultRoles) {
      await Role.updateOne(
        { name: role.name },
        { $set: role },
        { upsert: true }
      );
    }
  }
}

export default SeedService;
