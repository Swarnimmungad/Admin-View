import { Schema, model } from "mongoose";

const auditLogSchema = new Schema(
  {
    type: { type: String, index: true },
    action: { type: String, required: true },
    actorId: { type: String },
    actorRole: { type: String },
    resourceType: { type: String },
    resourceId: { type: String },
    reason: { type: String },
    payload: Schema.Types.Mixed,
    prevHash: { type: String, default: "" },
    hash: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "audits" }
);

auditLogSchema.index({ at: -1 });

export default model("AuditLog", auditLogSchema);
