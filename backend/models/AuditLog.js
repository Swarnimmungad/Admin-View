import { Schema, model } from "mongoose";

const auditLogSchema = new Schema(
  {
    orgId: { type: String, required: true },
    actorUserId: { type: String },
    actorRole: { type: String },
    actionType: {
      type: String,
      enum: [
        "CONSENT_ENABLED",
        "CONSENT_DISABLED",
        "CONSENT_REQUIRED_ACCEPTED",
        "EVIDENCE_VIEW_REQUESTED",
        "CASE_ACTION",
        "LOGIN_BLOCKED_NO_CONSENT",
      ],
      required: true,
    },
    targetType: {
      type: String,
      enum: ["CONSENT", "EVIDENCE", "CASE", "AUTH"],
      required: true,
    },
    targetId: { type: String },
    ts: { type: Date, default: Date.now },
    metadata: Schema.Types.Mixed,
    hashChain: {
      prevHash: { type: String, default: "" },
      currentHash: { type: String, required: true },
    },
  },
  { timestamps: true, collection: "audit_logs" }
);

auditLogSchema.index({ orgId: 1 });
auditLogSchema.index({ ts: 1 });
auditLogSchema.index({ actionType: 1 });

export default model("AuditLog", auditLogSchema);
