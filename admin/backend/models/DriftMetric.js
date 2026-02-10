import { Schema, model } from "mongoose";

const driftMetricSchema = new Schema(
  {
    feature: { type: String, required: true },
    value: { type: Number, required: true },
    threshold: { type: Number, required: true },
    status: { type: String, enum: ["ok", "warning", "alert"], default: "ok" },
    computedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "drift_metrics" }
);

driftMetricSchema.index({ computedAt: -1 });

export default model("DriftMetric", driftMetricSchema);
