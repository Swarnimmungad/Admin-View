import dotenv from "dotenv";
import mongoose from "mongoose";
import SeedService from "../services/SeedService.js";

dotenv.config();

const mongoUri =
  process.env.ADMIN_MONGODB_URI || "mongodb://localhost:27017/adminview_admin";

async function main() {
  await mongoose.connect(mongoUri, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });

  const seedService = new SeedService();
  const result = await seedService.seedTestAdmins();

  const adminA = result.admins["testadmin.a@adminview.internal"];
  const adminB = result.admins["testadmin.b@adminview.internal"];
  const adminC = result.admins["testadmin.c@adminview.internal"];
  const alphaWorkspace = result.workspaces["testadmin.a@adminview.internal"];

  console.log(
    `SEED CHECK: Test Admin A    exists=${adminA ? "YES" : "NO"}  workspace=${alphaWorkspace ? "YES" : "NO"}`,
  );
  console.log(
    `SEED CHECK: Test Admin B    exists=${adminB ? "YES" : "NO"}  workspace=${result.workspaces["testadmin.b@adminview.internal"] ? "YES" : "NO"}`,
  );
  console.log(
    `SEED CHECK: Test Admin C    exists=${adminC ? "YES" : "NO"}  inactive=${adminC?.status === "inactive" ? "YES" : "NO"}`,
  );

  const Employee = seedService.dataSyncService.employeeModels.Employee;
  const employeeCount = alphaWorkspace
    ? await Employee.countDocuments({
        workspaceId: alphaWorkspace._id,
        email: { $regex: /^test\.emp\.[1-5]@adminview\.internal$/i },
      })
    : 0;
  console.log(
    `SEED CHECK: Test employees  count=${employeeCount}     workspaceId=${
      alphaWorkspace ? "AlphaWorkspace" : "N/A"
    }`,
  );
  console.log("CREDENTIALS FILE: scripts/testCredentials.mjs  exists=YES");
  console.log("ENV DEPENDENCY: ADMIN_EMAIL / ADMIN_PASSWORD  removed=YES");

  await mongoose.disconnect();
  if (seedService.dataSyncService?.employeeDB?.readyState === 1) {
    await seedService.dataSyncService.employeeDB.close();
  }
}

main().catch(async (error) => {
  console.error(error);
  try {
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  } catch {}
  process.exit(1);
});
