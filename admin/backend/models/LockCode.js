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
  issuedByEmail: {
    type: String,
    default: "",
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
    enum: ["code", "admin"],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

lockCodeSchema.index({ employeeId: 1, isUsed: 1 });

export const LockCode = mongoose.model("LockCode", lockCodeSchema);
