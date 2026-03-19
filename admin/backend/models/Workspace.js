import mongoose from "mongoose";

const workspaceSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  primaryAdminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AdminUser",
    required: true,
  },
  adminIds: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AdminUser",
    },
  ],
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

workspaceSchema.index({ primaryAdminId: 1 });
workspaceSchema.index({ adminIds: 1 });

export default mongoose.model("Workspace", workspaceSchema);
