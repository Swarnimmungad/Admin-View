import mongoose from "mongoose";

const delegatedAccessSchema = new mongoose.Schema({
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    required: true,
  },
  workspaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Workspace",
    required: true,
  },
  grantedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    default: null,
  },
  accessRequestId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AccessRequest",
  },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

delegatedAccessSchema.index({ adminId: 1, isActive: 1, expiresAt: 1 });
delegatedAccessSchema.index({ workspaceId: 1, isActive: 1 });

export default mongoose.model("DelegatedAccess", delegatedAccessSchema);
