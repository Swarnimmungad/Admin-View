import mongoose from "mongoose";
import dotenv from "dotenv";
import { fileURLToPath } from "url";

import AdminUser from "../models/AdminUser.js";
import Workspace from "../models/Workspace.js";
import Employee from "../../../backend/models/Employee.js";

dotenv.config();
dotenv.config({ path: "../../backend/.env" });

async function getConnections() {
  const adminUri = process.env.ADMIN_MONGODB_URI || process.env.MONGODB_URI;
  const employeeUri =
    process.env.EMPLOYEE_MONGODB_URI || process.env.MONGODB_URI;

  const adminConn = await mongoose.createConnection(adminUri).asPromise();
  const employeeConn = await mongoose.createConnection(employeeUri).asPromise();

  return { adminConn, employeeConn };
}

export async function assignOrphanEmployees(options = {}) {
  const { silent = false } = options;
  const log = (...args) => {
    if (!silent) console.log(...args);
  };

  const { adminConn, employeeConn } = await getConnections();

  try {
    const Admin = adminConn.model("AdminUser", AdminUser.schema);
    const WorkspaceModel = adminConn.model("Workspace", Workspace.schema);
    const EmployeeModel = employeeConn.model("Employee", Employee.schema);

    const primaryAdmin = await Admin.findOne({
      status: "active",
      email: { $not: /@adminview\.internal$/ },
    })
      .sort({ createdAt: 1 })
      .select("name username email workspaceId")
      .lean();

    if (!primaryAdmin) {
      throw new Error("No real admin found");
    }

    log(`Primary admin: ${primaryAdmin.email}`);

    let workspace = null;

    if (primaryAdmin.workspaceId) {
      workspace = await WorkspaceModel.findOne({
        _id: primaryAdmin.workspaceId,
        isActive: true,
      });
    }

    if (!workspace) {
      workspace = await WorkspaceModel.findOne({
        primaryAdminId: primaryAdmin._id,
        isActive: true,
      }).sort({ createdAt: 1 });
    }

    if (!workspace) {
      workspace = await WorkspaceModel.create({
        name: `${primaryAdmin.name || primaryAdmin.username || primaryAdmin.email}'s Workspace`,
        primaryAdminId: primaryAdmin._id,
        adminIds: [primaryAdmin._id],
        isActive: true,
      });
      log(`Created workspace: ${workspace.name}`);
    } else {
      log(`Found workspace: ${workspace.name}`);
    }

    await Promise.all([
      WorkspaceModel.findByIdAndUpdate(workspace._id, {
        $addToSet: { adminIds: primaryAdmin._id },
      }),
      Admin.findByIdAndUpdate(primaryAdmin._id, {
        workspaceId: workspace._id,
      }),
    ]);

    const orphanFilter = {
      $or: [{ workspaceId: { $exists: false } }, { workspaceId: null }],
    };
    const orphanEmployees = await EmployeeModel.find(orphanFilter)
      .select("employeeId name email workspaceId")
      .lean();
    log(`Found ${orphanEmployees.length} employees without workspace`);

    let orphanAssigned = 0;
    if (orphanEmployees.length > 0) {
      const result = await EmployeeModel.updateMany(orphanFilter, {
        $set: { workspaceId: workspace._id },
      });
      orphanAssigned = result.modifiedCount || 0;
      log(`Assigned ${orphanAssigned} employees to ${workspace.name}`);
    }

    const ownedEmployees = await EmployeeModel.find({
      email: primaryAdmin.email,
      workspaceId: { $ne: workspace._id },
    })
      .select("employeeId email workspaceId")
      .lean();

    let alignedOwnedEmployees = 0;
    if (ownedEmployees.length > 0) {
      const ownedResult = await EmployeeModel.updateMany(
        {
          email: primaryAdmin.email,
          workspaceId: { $ne: workspace._id },
        },
        {
          $set: { workspaceId: workspace._id },
        },
      );
      alignedOwnedEmployees = ownedResult.modifiedCount || 0;
      log(
        `Aligned ${alignedOwnedEmployees} employee record(s) matching ${primaryAdmin.email} to ${workspace.name}`,
      );
    }

    const total = await EmployeeModel.countDocuments({});
    const withWs = await EmployeeModel.countDocuments({
      workspaceId: { $exists: true, $ne: null },
    });
    const visibleToPrimaryAdmin = await EmployeeModel.countDocuments({
      workspaceId: workspace._id,
    });

    log(`\nResult:`);
    log(`  Total employees:          ${total}`);
    log(`  With workspace assigned:  ${withWs}`);
    log(`  Still missing workspace:  ${total - withWs}`);
    log(`  Workspace:                ${workspace.name} (${workspace._id})`);

    return {
      primaryAdminEmail: primaryAdmin.email,
      workspaceId: workspace._id.toString(),
      workspaceName: workspace.name,
      total,
      withWorkspace: withWs,
      missingWorkspace: total - withWs,
      orphanAssigned,
      alignedOwnedEmployees,
      visibleToPrimaryAdmin,
    };
  } finally {
    await Promise.allSettled([adminConn.close(), employeeConn.close()]);
  }
}

const isDirectRun =
  process.argv[1] &&
  fileURLToPath(import.meta.url).toLowerCase() ===
    process.argv[1].toLowerCase();

if (isDirectRun) {
  assignOrphanEmployees()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}
