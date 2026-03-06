import mongoose from "mongoose";

let adminConn = null;

const ADMIN_COLLECTION = process.env.ADMIN_USERS_COLLECTION || "adminusers";

async function getAdminConnection() {
  const uri = process.env.ADMIN_MONGODB_URI;
  if (!uri) {
    return mongoose.connection;
  }

  if (adminConn && adminConn.readyState === 1) {
    return adminConn;
  }

  adminConn = await mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: 5000,
  }).asPromise();

  return adminConn;
}

export async function resolveAdminEmail() {
  const conn = await getAdminConnection();
  const db = conn.db;
  if (!db) {
    throw new Error("Admin database connection unavailable");
  }

  const admin =
    (await db.collection(ADMIN_COLLECTION).findOne(
      { email: { $exists: true }, role: { $in: ["admin", "super_admin"] } },
      { projection: { email: 1 } }
    )) ||
    (await db.collection(ADMIN_COLLECTION).findOne(
      { email: { $exists: true }, isActive: true },
      { projection: { email: 1 } }
    )) ||
    (await db.collection(ADMIN_COLLECTION).findOne(
      { email: { $exists: true } },
      { projection: { email: 1 } }
    ));

  if (!admin?.email) {
    throw new Error(
      `No admin email found in collection '${ADMIN_COLLECTION}'`
    );
  }

  return admin.email;
}

