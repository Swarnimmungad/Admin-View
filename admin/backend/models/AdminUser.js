import { Schema, model } from "mongoose";
import bcrypt from "bcryptjs";

const adminUserSchema = new Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
      minLength: 6,
    },
    role: {
      type: String,
      enum: [
        "superadmin",
        "super-admin",
        "security-analyst",
        "manager",
        "admin",
      ],
      default: "security-analyst",
    },
    permissions: [
      {
        type: String,
        enum: [
          "view-analytics",
          "manage-alerts",
          "export-reports",
          "system-config",
          "user-management",
          "view_cases",
          "manage_cases",
          "view_evidence",
          "manage_system",
          "view_monitoring",
          "manage_users",
          "CASE_VIEW",
          "CASE_ACTION",
          "EVIDENCE_VIEW",
          "CONFIG_MANAGE",
          "MONITORING_VIEW",
          "USER_MANAGE",
        ],
      },
    ],
    managedDepartments: [
      {
        type: String,
        enum: [
          "IT Security",
          "Finance",
          "HR",
          "Marketing",
          "Sales",
          "Operations",
          "Development",
          "Admin",
          "Legal",
          "Support",
        ],
      },
    ],
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
    },
    status: {
      type: String,
      enum: ["active", "inactive", "suspended"],
      default: "active",
    },
    lastLogin: Date,
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving
adminUserSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password method
adminUserSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

export default model("AdminUser", adminUserSchema);
