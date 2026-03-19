import mongoose from "mongoose";

const accessRequestSchema = new mongoose.Schema({
  requestingAdminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    required: true,
  },
  targetWorkspaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Workspace",
    required: true,
  },
  targetAdminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    required: true,
  },
  approverAdminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
  },
  reason: {
    type: String,
    required: true,
    minlength: 10,
    maxlength: 500,
  },
  status: {
    type: String,
    enum: ["pending", "approved", "denied", "expired"],
    default: "pending",
  },
  approvalToken: {
    type: String,
    required: true,
    unique: true,
    select: false,
  },
  expiresAt: { type: Date, required: true },
  respondedAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

accessRequestSchema.index({ requestingAdminId: 1, createdAt: -1 });
accessRequestSchema.index({ targetWorkspaceId: 1, status: 1 });
accessRequestSchema.index({ expiresAt: 1 });

export default mongoose.model("AccessRequest", accessRequestSchema);
