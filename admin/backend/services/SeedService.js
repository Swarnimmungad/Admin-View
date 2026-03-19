import bcrypt from "bcryptjs";
import Permission from "../models/Permission.js";
import Role from "../models/Role.js";
import AdminUser from "../models/AdminUser.js";
import Workspace from "../models/Workspace.js";
import DataSyncService from "./DataSync.js";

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

const testAdminSeeds = [
  {
    username: "Test Admin Alpha",
    email: "testadmin.a@adminview.internal",
    password: "AdminView_TestA_2026!",
    role: "admin",
    status: "active",
    workspaceName: "Test Workspace Alpha",
  },
  {
    username: "Test Admin Beta",
    email: "testadmin.b@adminview.internal",
    password: "AdminView_TestB_2026!",
    role: "admin",
    status: "active",
    workspaceName: "Test Workspace Beta",
  },
  {
    username: "Test Admin Charlie",
    email: "testadmin.c@adminview.internal",
    password: "AdminView_TestC_2026!",
    role: "admin",
    status: "inactive",
    workspaceName: "Test Workspace Charlie",
  },
];

const testEmployees = Array.from({ length: 5 }, (_, index) => ({
  employeeId: `TEST-ALPHA-${index + 1}`,
  name: `Test Employee ${index + 1}`,
  email: `test.emp.${index + 1}@adminview.internal`,
  password: "Employee_Test_2026!",
  department: "IT Security",
  position: "Security Analyst",
  status: "active",
  riskLevel: "low",
  isActive: true,
}));

async function ensureWorkspaceForAdmin(admin, workspaceName) {
  let workspace = await Workspace.findOne({ primaryAdminId: admin._id });
  if (!workspace) {
    workspace = await Workspace.create({
      name: workspaceName,
      primaryAdminId: admin._id,
      adminIds: [admin._id],
    });
  } else {
    if (workspace.name !== workspaceName) {
      workspace.name = workspaceName;
    }
    if (!workspace.adminIds.some((id) => id.toString() === admin._id.toString())) {
      workspace.adminIds.push(admin._id);
    }
    await workspace.save();
  }

  if (!admin.workspaceId || admin.workspaceId.toString() !== workspace._id.toString()) {
    admin.workspaceId = workspace._id;
    await admin.save();
  }

  return workspace;
}

class SeedService {
  constructor() {
    this.dataSyncService = new DataSyncService();
  }

  async ensureBaseRolesAndPermissions() {
    for (const perm of defaultPermissions) {
      await Permission.updateOne(
        { key: perm.key },
        { $setOnInsert: perm },
        { upsert: true },
      );
    }
    for (const role of defaultRoles) {
      await Role.updateOne(
        { name: role.name },
        { $set: role },
        { upsert: true },
      );
    }
  }

  async ensureTestAdmins() {
    const basePermissions = ["CASE_VIEW", "CASE_ACTION", "EVIDENCE_VIEW", "MONITORING_VIEW"];
    const created = {};

    for (const seed of testAdminSeeds) {
      const existing = await AdminUser.findOne({ email: seed.email });
      if (!existing) {
        const hashed = await bcrypt.hash(seed.password, 10);
        const createdAdmin = await AdminUser.create({
          username: seed.username,
          email: seed.email,
          password: hashed,
          role: seed.role,
          status: seed.status,
          isActive: true,
          permissions: basePermissions,
        });
        created[seed.email] = createdAdmin;
      } else {
        await AdminUser.updateOne(
          { _id: existing._id },
          {
            $set: {
              username: seed.username,
              role: seed.role,
              status: seed.status,
              isActive: true,
              permissions: existing.permissions?.length ? existing.permissions : basePermissions,
            },
          },
        );
        created[seed.email] = await AdminUser.findById(existing._id);
      }
    }

    const workspaceMap = {};
    for (const seed of testAdminSeeds) {
      const admin = created[seed.email];
      if (!admin) {
        continue;
      }
      workspaceMap[seed.email] = await ensureWorkspaceForAdmin(admin, seed.workspaceName);
    }

    if (workspaceMap["testadmin.a@adminview.internal"]) {
      const alphaWorkspaceId = workspaceMap["testadmin.a@adminview.internal"]._id;
      await this.ensureTestEmployees(alphaWorkspaceId);
    }

    return {
      admins: created,
      workspaces: workspaceMap,
    };
  }

  async ensureTestEmployees(alphaWorkspaceId) {
    while (!this.dataSyncService.employeeModels.Employee) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const Employee = this.dataSyncService.employeeModels.Employee;
    const hashedPassword = await bcrypt.hash("Employee_Test_2026!", 10);

    for (const employeeSeed of testEmployees) {
      const existing = await Employee.findOne({ email: employeeSeed.email });
      if (!existing) {
        await Employee.create({
          ...employeeSeed,
          password: hashedPassword,
          workspaceId: alphaWorkspaceId,
        });
        continue;
      }

      await Employee.updateOne(
        { _id: existing._id },
        {
          $set: {
            name: employeeSeed.name,
            department: employeeSeed.department,
            position: employeeSeed.position,
            status: employeeSeed.status,
            riskLevel: employeeSeed.riskLevel,
            isActive: true,
            workspaceId: alphaWorkspaceId,
          },
        },
      );
    }
  }

  async assignExistingEmployeesToWorkspaces() {
    while (!this.dataSyncService.employeeModels.Employee) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const Employee = this.dataSyncService.employeeModels.Employee;
    const workspaces = await Workspace.find({ isActive: true }).sort({ createdAt: 1 }).lean();
    const firstWorkspace = workspaces[0];
    const alphaWorkspace = workspaces.find(
      (workspace) => workspace.name === "Test Workspace Alpha",
    );

    if (!firstWorkspace) {
      return;
    }

    const employees = await Employee.find({}).select("employeeId workspaceId email").lean();
    for (const employee of employees) {
      if (employee.workspaceId) {
        continue;
      }
      const targetWorkspace =
        employee.employeeId?.startsWith("TIMING_TEST_") && alphaWorkspace
          ? alphaWorkspace
          : firstWorkspace;
      await Employee.updateOne(
        { _id: employee._id },
        { $set: { workspaceId: targetWorkspace._id } },
      );
    }
  }

  async seedTestAdmins() {
    await this.ensureBaseRolesAndPermissions();
    const seeded = await this.ensureTestAdmins();
    await this.assignExistingEmployeesToWorkspaces();
    return seeded;
  }

  async ensureDefaults() {
    await this.ensureBaseRolesAndPermissions();
    return AdminUser.find({}).sort({ createdAt: 1 });
  }
}

export default SeedService;
