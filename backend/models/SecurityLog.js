import { Schema, model } from "mongoose";

const securityLogSchema = new Schema(
  {
    level: {
      type: String,
      enum: ["INFO", "WARN", "CRITICAL"],
      required: true,
    },
    category: {
      type: String,
      enum: [
        "AUTH",
        "CONSENT",
        "ITS_SCORE",
        "REMOTE_ACTION",
        "CAMERA",
        "AGENT",
        "SCREEN_ANALYSIS",
        "AUTO_LOCK",
        "MOOD",
        "FORECAST",
        "ANOMALY",
        "SYSTEM",
      ],
      required: true,
    },
    employeeId: { type: String, index: true },
    deviceId: { type: String, default: "" },
    message: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "security_logs" }
);

securityLogSchema.index({ level: 1, createdAt: -1 });
securityLogSchema.index({ category: 1, createdAt: -1 });

export default model("SecurityLog", securityLogSchema);
