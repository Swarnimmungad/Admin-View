import { Schema, model } from "mongoose";

const deviceSchema = new Schema(
  {
    deviceId: { type: String, required: true, unique: true },
    orgId: { type: String, default: "default" },
    userId: { type: String },
    hostname: String,
    os: String,
    lastSeenAt: Date,
    metadata: Schema.Types.Mixed,
  },
  { timestamps: true, collection: "devices" }
);

deviceSchema.index({ orgId: 1, userId: 1 });

export default model("Device", deviceSchema);
