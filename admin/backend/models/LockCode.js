import mongoose from "mongoose";

const lockCodeSchema = new mongoose.Schema({
  employeeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
    required: true,
  },
  code: {
    type: String,
    required: true,
  },
  issuedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    required: true,
  },
  reason: {
    type: String,
    required: true,
  },
  isUsed: {
    type: Boolean,
    default: false,
  },
  usedAt: {
    type: Date,
  },
  unlockedBy: {
    type: String,
    enum: ["code", "admin", "expiry"],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
});

lockCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
lockCodeSchema.index({ employeeId: 1, isUsed: 1 });

export const LockCode = mongoose.model("LockCode", lockCodeSchema);
