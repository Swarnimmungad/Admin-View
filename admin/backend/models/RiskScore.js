import { Schema, model } from "mongoose";

const riskScoreSchema = new Schema(
  {
    org_id: { type: String, default: "default" },
    user_id: { type: String },
    device_id: { type: String },
    window_start: Date,
    window_end: Date,
    score: { type: Number, min: 0, max: 1 },
    rf_score: { type: Number, min: 0, max: 1 },
    anomaly_score: { type: Number, min: 0, max: 1 },
    rule_score: { type: Number, min: 0, max: 1 },
    reasons: [{ type: String }],
    features: Schema.Types.Mixed,
    model_version: String,
  },
  { timestamps: true, collection: "risk_scores" }
);

riskScoreSchema.index({ user_id: 1, window_start: -1 });

export default model("RiskScore", riskScoreSchema);
