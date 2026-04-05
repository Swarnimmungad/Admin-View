import express from "express";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import AdminUser from "../models/AdminUser.js";
import SystemAlert from "../models/SystemAlerts.js";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import Role from "../models/Role.js";
import UserRole from "../models/UserRole.js";

const router = express.Router();

// Rate limiting for auth routes
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  skip: (req) => {
    if (process.env.NODE_ENV === "production") return false;
    const email = String(req.body?.email || "").toLowerCase();
    return email.endsWith("@adminview.internal");
  },
  message: {
    success: false,
    message: "Too many login attempts, please try again later",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const registerLimit = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // 3 registrations per hour
  message: {
    success: false,
    message: "Too many registration attempts, please try again later",
  },
});

// ================================
// AUTHENTICATION ROUTES
// ================================

// Admin Registration
router.post("/register", registerLimit, async (req, res) => {
  try {
    const {
      username,
      email,
      password,
      role = "admin",
      permissions = [],
      managedDepartments = [],
    } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Username, email and password are required",
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Invalid email format",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const existing = await AdminUser.findOne({
      $or: [
        { email: email.toLowerCase() },
        { username: username.toLowerCase() },
      ],
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: "Admin already exists",
      });
    }

    const roleMap = {
      "security-analyst": "analyst",
      "super-admin": "superadmin",
    };
    const roleName = roleMap[role] || role;
    const roleDoc = await Role.findOne({ name: roleName }).lean();
    const defaultPermissions = roleDoc?.permissions || [];

    const admin = new AdminUser({
      username: username.toLowerCase(),
      email: email.toLowerCase(),
      // Let the AdminUser pre-save hook hash exactly once.
      password,
      role,
      permissions: permissions.length ? permissions : defaultPermissions,
      managedDepartments: Array.isArray(managedDepartments)
        ? managedDepartments
        : [],
      isActive: true,
      loginCount: 0,
      createdAt: new Date(),
    });

    await admin.save();

    if (roleDoc) {
      await UserRole.updateOne(
        { userId: admin._id, roleId: roleDoc._id },
        { $setOnInsert: { userId: admin._id, roleId: roleDoc._id } },
        { upsert: true }
      );
    }

    res.status(201).json({
      success: true,
      message: "Admin registered successfully",
      admin: {
        id: admin._id,
        username: admin.username,
        email: admin.email,
        role: admin.role,
        permissions: admin.permissions,
        managedDepartments: admin.managedDepartments || [],
      },
    });
  } catch (error) {
    console.error("Admin register error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

/* =========================
   ADMIN LOGIN
========================= */
router.post("/login", authLimit, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const admin = await AdminUser.findOne({
      email: email.toLowerCase(),
    });

    if (!admin || !admin.isActive || admin.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }
    const isMatch = await admin.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    admin.lastLogin = new Date();
    admin.loginCount += 1;
    await admin.save();

    const jwtSecret = process.env.ADMIN_JWT_SECRET;
    if (!jwtSecret) {
      throw new Error("ADMIN_JWT_SECRET not configured");
    }

    const token = jwt.sign(
      {
        adminId: admin._id.toString(),
        role: admin.role,
        permissions: admin.permissions,
      },
      jwtSecret,
      { expiresIn: "8h" }
    );

    res.json({
      success: true,
      message: "Login successful",
      token,
      admin: {
        id: admin._id,
        username: admin.username,
        email: admin.email,
        role: admin.role,
        permissions: admin.permissions,
        managedDepartments: admin.managedDepartments || [],
      },
    });
  } catch (error) {
    console.error("Admin login error:", error);
    res.status(500).json({
      success: false,
      message: "Server error during login",
    });
  }
});

/* =========================
   TOKEN VERIFY
========================= */
router.get("/verify", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Missing token",
      });
    }

    const token = authHeader.slice(7);
    const decoded = jwt.verify(
      token,
      process.env.ADMIN_JWT_SECRET
    );

    const admin = await AdminUser.findById(decoded.adminId).select(
      "-password"
    );

    if (!admin || !admin.isActive || admin.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Invalid token",
      });
    }

    res.json({
      success: true,
      admin,
    });
  } catch (error) {
    console.error("Token verify error:", error);
    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
});

// Refresh Token
router.post("/refresh", async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Refresh token required",
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET ||
        process.env.ADMIN_JWT_SECRET ||
        "your-secret-key-change-this"
    );

    const admin = await AdminUser.findById(decoded.id || decoded.adminId);

    if (!admin || !admin.isActive || admin.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Invalid refresh token or account disabled",
      });
    }

    // Generate new token
    const newToken = jwt.sign(
      {
        id: admin._id,
        adminId: admin._id,
        email: admin.email,
        username: admin.username,
        role: admin.role,
        permissions: admin.permissions,
      },
      process.env.JWT_SECRET ||
        process.env.ADMIN_JWT_SECRET ||
        "your-secret-key-change-this",
      { expiresIn: "24h" }
    );

    res.json({
      success: true,
      token: newToken,
      message: "Token refreshed successfully",
    });
  } catch (error) {
    console.error("❌ Token refresh error:", error);
    res.status(401).json({
      success: false,
      message: "Failed to refresh token",
      error: error.message,
    });
  }
});

// Logout
router.post("/logout", (req, res) => {
  // In a stateless JWT system, logout is handled client-side
  // But we can log the action
  res.json({
    success: true,
    message: "Logout successful",
  });
});

// ================================
// PROFILE MANAGEMENT ROUTES
// ================================

// Get Admin Profile
router.get("/profile", adminAuthMiddleware, async (req, res) => {
  try {
    const adminId = req.admin.id;
    const admin = await AdminUser.findById(adminId).select("-password");

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found",
      });
    }

    // Calculate system stats
    const systemStats = {
      totalLogins: admin.loginCount || 0,
      accountAge: Math.floor(
        (new Date() - admin.createdAt) / (1000 * 60 * 60 * 24)
      ), // days
      lastIpAddress: req.ip,
      browserInfo: req.headers["user-agent"] || "Unknown",
      sessionsToday: admin.loginCount || 0, // You can implement daily session tracking
    };

    res.json({
      success: true,
      admin: {
        ...admin.toObject(),
        systemStats,
      },
    });
  } catch (error) {
    console.error("❌ Get admin profile error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get admin profile",
      error: error.message,
    });
  }
});

// Update Admin Profile
router.put("/profile", adminAuthMiddleware, async (req, res) => {
  try {
    const adminId = req.admin.id;
    const updates = req.body;

    // Remove sensitive fields that shouldn't be updated via this route
    delete updates.password;
    delete updates.role;
    delete updates.permissions;
    delete updates._id;
    delete updates.loginCount;
    delete updates.createdAt;
    delete updates.isActive;

    // Validate email if being updated
    if (updates.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(updates.email)) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid email address",
        });
      }
      updates.email = updates.email.toLowerCase();
    }

    // Validate username if being updated
    if (updates.username) {
      updates.username = updates.username.toLowerCase();
    }

    const admin = await AdminUser.findByIdAndUpdate(
      adminId,
      {
        $set: {
          ...updates,
          updatedAt: new Date(),
        },
      },
      { new: true }
    ).select("-password");

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found",
      });
    }
    res.json({
      success: true,
      admin,
      message: "Profile updated successfully",
    });
  } catch (error) {
    console.error("❌ Update admin profile error:", error);
    if (error?.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Username or email already in use",
        error: error.message,
      });
    }
    res.status(500).json({
      success: false,
      message: "Failed to update admin profile",
      error: error.message,
    });
  }
});

// Change Password
router.put("/change-password", adminAuthMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const adminId = req.admin.id;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters long",
      });
    }

    const admin = await AdminUser.findById(adminId);
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found",
      });
    }

    // Verify current password
    const isCurrentPasswordValid = await admin.comparePassword(currentPassword);
    if (!isCurrentPasswordValid) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    // Set plain password; model pre-save hook hashes it.
    admin.password = newPassword;
    admin.updatedAt = new Date();
    await admin.save();
    res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("❌ Change password error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to change password",
      error: error.message,
    });
  }
});

// ================================
// SYSTEM STATS & SETUP ROUTES
// ================================

// Get System Stats
router.get("/system-stats", adminAuthMiddleware, async (req, res) => {
  try {
    // Lazy load DataSync to avoid circular imports
    let Employee, Session, FullTrackingParameters;

    try {
      const { default: DataSyncService } = await import(
        "../services/DataSync.js"
      );
      const dataSyncService = new DataSyncService();

      // Wait for DataSync to be ready with timeout
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error("DataSync timeout"));
        }, 5000);

        const checkReady = () => {
          if (dataSyncService.employeeModels.Employee) {
            clearTimeout(timeout);
            Employee = dataSyncService.employeeModels.Employee;
            Session = dataSyncService.employeeModels.Session;
            FullTrackingParameters =
              dataSyncService.employeeModels.FullTrackingParameters;
            resolve();
          } else {
            setTimeout(checkReady, 100);
          }
        };
        checkReady();
      });
    } catch (error) {
      console.warn("⚠️ DataSync not available for system stats");
    }

    // Get basic counts
    const [
      totalEmployees,
      activeEmployees,
      activeSessions,
      totalSessions,
      totalAlerts,
      criticalAlerts,
    ] = await Promise.all([
      Employee ? Employee.countDocuments({ isActive: true }) : 0,
      Employee ? Employee.countDocuments({ status: "active" }) : 0,
      Session ? Session.countDocuments({ status: "active" }) : 0,
      Session ? Session.countDocuments() : 0,
      SystemAlert.countDocuments(),
      SystemAlert.countDocuments({ severity: "critical" }),
    ]);

    // Calculate uptime
    const uptime = process.uptime();
    const uptimeFormatted =
      uptime > 3600
        ? `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m`
        : `${Math.floor(uptime / 60)}m`;

    // Get memory usage
    const memUsage = process.memoryUsage();
    const memoryFormatted = `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`;

    const stats = {
      totalEmployees,
      activeEmployees,
      totalAlerts,
      criticalAlerts,
      systemUptime: uptimeFormatted,
      lastSyncTime: new Date().toISOString(),
      memoryUsage: memoryFormatted,
      totalSessions,
      activeSessions,
      serverInfo: {
        nodeVersion: process.version,
        platform: process.platform,
        uptime: Math.floor(uptime),
      },
    };

    res.json({
      success: true,
      stats,
    });
  } catch (error) {
    console.error("❌ Get system stats error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get system stats",
      error: error.message,
    });
  }
});

// Create Initial Admin User (for setup)
router.post("/setup", async (req, res) => {
  try {
    // Check if any admin users exist
    const adminCount = await AdminUser.countDocuments();
    if (adminCount > 0) {
      return res.status(400).json({
        success: false,
        message: "Admin users already exist. Use /register endpoint instead.",
      });
    }

    const {
      username = "admin",
      email = "admin@threatguard.ai",
      password = "admin123",
    } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Username, email, and password are required",
      });
    }

    // Create super admin
    const admin = new AdminUser({
      username: username.toLowerCase(),
      email: email.toLowerCase(),
      // Let the AdminUser pre-save hook hash exactly once.
      password,
      role: "superadmin",
      permissions: [
        "CASE_VIEW",
        "CASE_ACTION",
        "EVIDENCE_VIEW",
        "CONFIG_MANAGE",
        "MONITORING_VIEW",
        "USER_MANAGE",
      ],
      isActive: true,
      createdAt: new Date(),
      loginCount: 0,
    });

    await admin.save();
    res.json({
      success: true,
      message: "Super admin created successfully",
      admin: {
        id: admin._id,
        username: admin.username,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("❌ Admin setup error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create admin user",
      error: error.message,
    });
  }
});

export default router;
