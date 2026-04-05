import mongoose from "mongoose";
import Session from "../models/Session.js";

const IS_DEV_LOCK_MODE =
  process.env.AGENT_ENV === "development" ||
  process.env.NODE_ENV !== "production";
const DEFAULT_ADMIN_MONGODB_URI = "mongodb://localhost:27017/adminview_admin";

let adminSecurityConnectionPromise = null;

async function getAdminSecurityConnection() {
  if (!adminSecurityConnectionPromise) {
    const adminMongoUri =
      process.env.ADMIN_MONGODB_URI ||
      process.env.ADMIN_MONGO_URI ||
      DEFAULT_ADMIN_MONGODB_URI;

    adminSecurityConnectionPromise = mongoose
      .createConnection(adminMongoUri)
      .asPromise()
      .catch((error) => {
        adminSecurityConnectionPromise = null;
        throw error;
      });
  }

  return adminSecurityConnectionPromise;
}

async function getDevUnlockCode(session) {
  if (!IS_DEV_LOCK_MODE || !session?.employeeId) return null;

  try {
    const employeeDoc = await mongoose.connection.db.collection("employees").findOne(
      { employeeId: session.employeeId },
      { projection: { _id: 1 } }
    );
    if (!employeeDoc?._id) return null;

    const adminDb = await getAdminSecurityConnection();
    const activeLockCode = await adminDb.collection("lockcodes").findOne(
      {
        employeeId: employeeDoc._id,
        isUsed: false,
      },
      {
        sort: { createdAt: -1 },
        projection: { code: 1 },
      }
    );

    return activeLockCode?.code ? String(activeLockCode.code) : null;
  } catch (error) {
    console.warn("[SessionGuard] Unable to load dev unlock code:", error.message);
    return null;
  }
}

export const sessionGuard = async (req, res, next) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return next();

  const session = await Session.findOne({ sessionId });
  if (!session) return next();

  if (session.status === "locked") {
    const devUnlockCode = await getDevUnlockCode(session);
    return res.status(423).json({
      code: "SESSION_LOCKED",
      message: session.lockReason || "Administrative security lock",
      reason: session.lockReason,
      ...(devUnlockCode ? { devUnlockCode } : {}),
    });
  }

  if (session.status === "terminated") {
    return res.status(401).json({
      code: "SESSION_TERMINATED",
    });
  }

  next();
};
