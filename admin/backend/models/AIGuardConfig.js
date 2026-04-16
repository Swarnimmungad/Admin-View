import mongoose from "mongoose";

const aiGuardConfigSchema = new mongoose.Schema(
  {
    officeHoursStart: { type: String, default: "09:00" },
    officeHoursEnd: { type: String, default: "19:00" },
    officeWorkDays: {
      type: [Number],
      default: [1, 2, 3, 4, 5],
    },
    manualOverride: { type: Boolean, default: false },
    manualOverrideActive: { type: Boolean, default: false },
    isCurrentlyActive: { type: Boolean, default: false },
    managerEmail: { type: String, default: process.env.IT_ADMIN_EMAIL || process.env.HR_EMAIL || "" },
    sustainedBreachDurationMs: { type: Number, default: 90000 },
    updatedAt: { type: Date, default: Date.now },
  },
  {
    collection: "aiGuardConfig",
    versionKey: false,
  },
);

export default mongoose.models.AIGuardConfig || mongoose.model("AIGuardConfig", aiGuardConfigSchema);
