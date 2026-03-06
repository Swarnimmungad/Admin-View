import { Schema, model } from "mongoose";

const unlockKeySchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true, index: true },
    keyHash: { type: String, required: true },
    used: { type: Boolean, default: false, index: true },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: "unlock_keys" }
);

unlockKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
unlockKeySchema.index({ employeeId: 1, used: 1 });

export default model("UnlockKey", unlockKeySchema);
