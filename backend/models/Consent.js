import { Schema, model } from "mongoose";

const consentSchema = new Schema(
  {
    orgId: { type: String, required: true },
    userId: { type: String, required: true },
    deviceId: { type: String, required: true },
    consentRequiredPolicyVersion: { type: String, required: true },
    consentEnabled: { type: Boolean, default: false },
    scopes: {
      screenshots: { type: Boolean, default: false },
      webcam: { type: Boolean, default: false },
    },
    enabledAt: Date,
    disabledAt: Date,
    lastUpdatedAt: { type: Date, default: Date.now },
    updatedBy: { type: String, enum: ["employee", "system"], default: "employee" },
  },
  { timestamps: true, collection: "consents" }
);

consentSchema.index({ orgId: 1, userId: 1, deviceId: 1 }, { unique: true });

export default model("Consent", consentSchema);
