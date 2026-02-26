import { Schema, model } from "mongoose";

const securityKeyAuditSchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    deviceId: { type: String, default: "" },
    sessionId: { type: String, default: "" },
    action: {
      type: String,
      enum: ["ISSUED", "REJECTED", "REVOKED"],
      required: true,
      index: true,
    },
    reason: { type: String, default: "" },
    keyId: { type: String, default: "" },
    expiresAt: Date,
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "security_key_audit" }
);

securityKeyAuditSchema.index({ employeeId: 1, createdAt: -1 });

export default model("SecurityKeyAudit", securityKeyAuditSchema);
