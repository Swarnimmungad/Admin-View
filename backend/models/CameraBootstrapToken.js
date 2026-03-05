import { Schema, model } from "mongoose";

const cameraBootstrapTokenSchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true, index: true },
    cameraToken: { type: String, required: true },
    tokenHash: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: "camera_bootstrap_tokens" }
);

cameraBootstrapTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
cameraBootstrapTokenSchema.index({ employeeId: 1, deviceId: 1, expiresAt: -1 });

export default model("CameraBootstrapToken", cameraBootstrapTokenSchema);
