import { Schema, model } from "mongoose";

const alertMetricSchema = new Schema(
  {
    adminId: { type: String, required: true },
    date: { type: String, required: true },
    falsePositives: { type: Number, default: 0 },
    totalAlerts: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "alert_metrics" }
);

alertMetricSchema.index({ adminId: 1, date: 1 }, { unique: true });

export default model("AlertMetric", alertMetricSchema);
