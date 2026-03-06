import { Schema, model } from "mongoose";

const adminNotificationSchema = new Schema(
  {
    type: {
      type: String,
      enum: [
        "its_breach",
        "screen_risk",
        "mood_anomaly",
        "forecast_alert",
        "anomaly_cluster",
        "drift_detected",
      ],
      required: true,
    },
    employeeId: { type: String, required: true, index: true },
    data: { type: Schema.Types.Mixed, default: {} },
    read: { type: Boolean, default: false },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
  },
  { timestamps: true, collection: "admin_notifications" }
);

adminNotificationSchema.index({ read: 1, createdAt: -1 });

export default model("AdminNotification", adminNotificationSchema);
