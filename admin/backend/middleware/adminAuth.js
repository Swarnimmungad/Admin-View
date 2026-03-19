import jwt from "jsonwebtoken";
import AdminUser from "../models/AdminUser.js";

const adminAuthMiddleware = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. No token provided.",
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.ADMIN_JWT_SECRET || "fallback-secret-key"
    );

    const admin = await AdminUser.findById(decoded.adminId).select("-password");

    if (!admin || !admin.isActive || admin.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Access denied. Invalid token or inactive account.",
      });
    }

    req.admin = admin;
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        message: "Access denied. Invalid token.",
      });
    }

    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Access denied. Token expired.",
      });
    }

    res.status(500).json({
      success: false,
      message: "Server error during authentication.",
    });
  }
};

export default adminAuthMiddleware;
