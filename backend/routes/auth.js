import { Router } from "express";
import pkg from "jsonwebtoken";
const { sign, verify } = pkg;
import mongoose from "mongoose";
import Employee from "../models/Employee.js";
import Session from "../models/Session.js";
import validation from "../middleware/validation.js";
import rate from "../middleware/auth.js";
import { createUniqueEmployeeId } from "../utils/employeeId.js";

const router = Router();
let adminLookupConnectionPromise = null;
const DEFAULT_ADMIN_MONGODB_URI = "mongodb://localhost:27017/adminview_admin";

async function getAdminLookupConnection() {
  if (!adminLookupConnectionPromise) {
    const adminMongoUri =
      process.env.ADMIN_MONGODB_URI ||
      process.env.ADMIN_MONGO_URI ||
      DEFAULT_ADMIN_MONGODB_URI;

    adminLookupConnectionPromise = mongoose
      .createConnection(adminMongoUri)
      .asPromise()
      .catch((error) => {
        adminLookupConnectionPromise = null;
        throw error;
      });
  }

  return adminLookupConnectionPromise;
}

async function assignDefaultWorkspace(employee) {
  if (!employee || employee.workspaceId) {
    return employee?.workspaceId || null;
  }

  try {
    const adminDb = await getAdminLookupConnection();
    const WorkspaceLookup =
      adminDb.models.WorkspaceLookup ||
      adminDb.model(
        "WorkspaceLookup",
        new mongoose.Schema(
          {
            name: String,
            primaryAdminId: mongoose.Schema.Types.ObjectId,
            adminIds: [mongoose.Schema.Types.ObjectId],
            isActive: Boolean,
          },
          { collection: "workspaces", strict: false },
        ),
      );
    const AdminLookup =
      adminDb.models.AdminLookup ||
      adminDb.model(
        "AdminLookup",
        new mongoose.Schema(
          {
            email: String,
            status: String,
            workspaceId: mongoose.Schema.Types.ObjectId,
          },
          { collection: "adminusers", strict: false },
        ),
      );

    const primaryAdmin = await AdminLookup.findOne({
      status: "active",
      email: { $not: /@adminview\.internal$/ },
    })
      .sort({ createdAt: 1 })
      .select("_id email workspaceId")
      .lean();

    let defaultWorkspace = null;

    if (primaryAdmin?._id) {
      if (primaryAdmin.workspaceId) {
        defaultWorkspace = await WorkspaceLookup.findOne({
          _id: primaryAdmin.workspaceId,
          isActive: true,
        }).lean();
      }

      if (!defaultWorkspace) {
        defaultWorkspace = await WorkspaceLookup.findOne({
          primaryAdminId: primaryAdmin._id,
          isActive: true,
        })
          .sort({ createdAt: 1 })
          .lean();
      }
    }

    if (!defaultWorkspace) {
      defaultWorkspace = await WorkspaceLookup.findOne({ isActive: true })
        .sort({ createdAt: 1 })
        .lean();
    }

    if (!defaultWorkspace?._id) {
      return null;
    }

    employee.workspaceId = defaultWorkspace._id;
    await employee.save();
    console.log(
      `[Auth] Assigned new employee ${employee.email} to workspace ${defaultWorkspace.name}`,
    );
    return defaultWorkspace._id;
  } catch (error) {
    console.warn(
      `[Auth] Workspace assignment skipped for ${employee?.email}: ${error.message}`,
    );
    return null;
  }
}

router.post(
  "/employee/login",
  rate.rateLimiters.login,
  validation.validateEmployeeLogin,
  async (req, res) => {
    try {
      const { email, password } = req.body;
      const employee = await Employee.findOne({ email, isActive: true });
      if (!employee) {
        return res.status(401).json({
          message: "Invalid email or password",
          code: "INVALID_CREDENTIALS",
        });
      }
      if (["blocked", "suspended"].includes(employee.status)) {
        return res.status(403).json({
          message: `Account is ${employee.status}. Contact your administrator.`,
          code: "ACCOUNT_RESTRICTED",
        });
      }
      const isMatch = await employee.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({
          message: "Invalid email or password",
          code: "INVALID_CREDENTIALS",
        });
      }

      // Update login statistics
      employee.statistics.lastLogin = new Date();
      employee.statistics.loginCount += 1;
      employee.lastActivity = new Date();
      await employee.save();

      // Generate JWT token
      const token = sign(
        {
          id: employee._id,
          employeeId: employee.employeeId,
          email: employee.email,
          role: "employee",
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRE || "24h" }
      );


      // Return success response
      res.json({
        success: true,
        message: "Login successful",
        token,
        user: employee.getSafeProfile(),
        userType: "employee",
        loginTime: new Date(),
        tokenExpiry: process.env.JWT_EXPIRE || "24h",
      });
    } catch (error) {
      console.error("Employee login error:", error);
      res.status(500).json({
        message: "Login service temporarily unavailable",
        code: "LOGIN_ERROR",
      });
    }
  }
);

// Employee Registration (for demo/development)
router.post(
  "/register/employee",
  validation.validateEmployeeRegistration,
  async (req, res) => {
    try {
      const { employeeId, name, email, password, department, position } =
        req.body;
      const normalizedEmployeeId = String(employeeId || "")
        .trim()
        .toUpperCase();


      // Check if employee already exists
      const duplicateQuery = [{ email }];
      if (normalizedEmployeeId) {
        duplicateQuery.push({ employeeId: normalizedEmployeeId });
      }
      const existingEmployee = await Employee.findOne({ $or: duplicateQuery });

      if (existingEmployee) {
        const field =
          existingEmployee.email === email ? "email" : "employee ID";
        return res.status(400).json({
          message: `Employee with this ${field} already exists`,
          code: "EMPLOYEE_EXISTS",
        });
      }

      // Create new employee
      const resolvedEmployeeId =
        normalizedEmployeeId ||
        (await createUniqueEmployeeId(async (candidate) =>
          Employee.exists({ employeeId: candidate })
        ));

      const employee = new Employee({
        employeeId: resolvedEmployeeId,
        name,
        email,
        password,
        department,
        position,
        status: "active",
        riskLevel: "low",
        personalInfo: {
          hireDate: new Date(),
          employeeType: "full-time",
        },
      });

      await employee.save();
      await assignDefaultWorkspace(employee);

      // Return success (without sensitive data)
      res.status(201).json({
        success: true,
        message: "Employee registered successfully",
        employee: {
          id: employee._id,
          employeeId: employee.employeeId,
          name: employee.name,
          email: employee.email,
          department: employee.department,
          position: employee.position,
          status: employee.status,
          workspaceId: employee.workspaceId || null,
        },
      });
    } catch (error) {
      console.error("Employee registration error:", error);

      if (error.code === 11000) {
        // Duplicate key error
        const field = Object.keys(error.keyPattern)[0];
        return res.status(400).json({
          message: `Employee with this ${field} already exists`,
          code: "DUPLICATE_FIELD",
        });
      }

      res.status(500).json({
        message: "Registration service temporarily unavailable",
        code: "REGISTRATION_ERROR",
      });
    }
  }
);

// Verify Token
router.get("/verify", async (req, res) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        message: "No authentication token provided",
        code: "NO_TOKEN",
      });
    }

    // Verify and decode token
    const decoded = verify(token, process.env.JWT_SECRET);

    // Check if it's an employee token
    if (decoded.role !== "employee") {
      return res.status(403).json({
        message: "Invalid token type",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    // Find employee
    const employee = await Employee.findById(decoded.id);
    if (!employee || !employee.isActive) {
      return res.status(401).json({
        message: "Employee account not found or inactive",
        code: "INVALID_EMPLOYEE",
      });
    }

    // Check account status
    if (["blocked", "suspended"].includes(employee.status)) {
      return res.status(403).json({
        message: `Account is ${employee.status}`,
        code: "ACCOUNT_RESTRICTED",
      });
    }

    // Return valid user data
    res.json({
      valid: true,
      user: employee.getSafeProfile(),
      userType: "employee",
      tokenExpiry: decoded.exp,
      serverTime: new Date(),
    });
  } catch (error) {
    console.error("Token verification error:", error);

    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        message: "Invalid authentication token",
        code: "INVALID_TOKEN",
      });
    } else if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        message: "Authentication token has expired",
        code: "TOKEN_EXPIRED",
      });
    }

    res.status(500).json({
      message: "Token verification service error",
      code: "VERIFICATION_ERROR",
    });
  }
});

// Refresh Token
router.post("/refresh", async (req, res) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        message: "No token provided for refresh",
        code: "NO_TOKEN",
      });
    }

    // Verify expired token (ignore expiration for refresh)
    const decoded = verify(token, process.env.JWT_SECRET, {
      ignoreExpiration: true,
    });

    if (decoded.role !== "employee") {
      return res.status(403).json({
        message: "Invalid token type",
        code: "INVALID_TOKEN_TYPE",
      });
    }

    // Find employee
    const employee = await Employee.findById(decoded.id);
    if (
      !employee ||
      !employee.isActive ||
      ["blocked", "suspended"].includes(employee.status)
    ) {
      return res.status(401).json({
        message: "Employee account not valid for refresh",
        code: "INVALID_EMPLOYEE",
      });
    }

    // Generate new token
    const newToken = sign(
      {
        id: employee._id,
        employeeId: employee.employeeId,
        email: employee.email,
        role: "employee",
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || "24h" }
    );

    res.json({
      success: true,
      token: newToken,
      message: "Token refreshed successfully",
      tokenExpiry: process.env.JWT_EXPIRE || "24h",
    });
  } catch (error) {
    console.error("Token refresh error:", error);
    res.status(500).json({
      message: "Token refresh service error",
      code: "REFRESH_ERROR",
    });
  }
});

// Logout (optional - mainly for logging)
router.post("/logout", async (req, res) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");
    let employeeId = null;

    if (token) {
      try {
        const decoded = verify(token, process.env.JWT_SECRET);
        employeeId = decoded?.employeeId || null;
      } catch (error) {
        // Ignore token verification errors during logout
      }
    }

    if (employeeId) {
      await Promise.all([
        Employee.findOneAndUpdate(
          { employeeId },
          {
            $set: {
              isOnline: false,
              sessionEndedAt: new Date(),
              currentSessionId: null,
            },
          }
        ),
        Session.updateMany(
          { employeeId, status: "active" },
          {
            $set: {
              status: "ended",
              endTime: new Date(),
              endReason: "logout",
            },
          }
        ),
      ]);
    }

    res.json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({
      message: "Logout service error",
      code: "LOGOUT_ERROR",
    });
  }
});

// Password change (authenticated employees only)
router.post("/change-password", async (req, res) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const decoded = verify(token, process.env.JWT_SECRET);
    const employee = await Employee.findById(decoded.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ message: "Both current and new passwords are required" });
    }

    if (newPassword.length < 6) {
      return res
        .status(400)
        .json({ message: "New password must be at least 6 characters" });
    }

    // Verify current password
    const isMatch = await employee.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    // Update password
    employee.password = newPassword;
    await employee.save();


    res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("Password change error:", error);
    res.status(500).json({ message: "Password change service error" });
  }
});

export default router;
