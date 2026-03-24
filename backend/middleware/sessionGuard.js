import Session from "../models/Session.js";

export const sessionGuard = async (req, res, next) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId) return next();

  const session = await Session.findOne({ sessionId });
  if (!session) return next();

  if (session.status === "locked") {
    return res.status(423).json({
      code: "SESSION_LOCKED",
      message: session.lockReason || "Administrative security lock",
      reason: session.lockReason,
    });
  }

  if (session.status === "terminated") {
    return res.status(401).json({
      code: "SESSION_TERMINATED",
    });
  }

  next();
};
