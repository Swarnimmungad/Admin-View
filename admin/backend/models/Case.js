import { Schema, model } from "mongoose";

const caseSchema = new Schema(
  {
    caseId: { type: String, required: true, unique: true },
    org_id: { type: String, default: "default" },
    user_id: { type: String },
    device_id: { type: String },
    status: {
      type: String,
      enum: ["open", "acknowledged", "escalated", "closed"],
      default: "open",
    },
    severity: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "low",
    },
    score: { type: Number, min: 0, max: 1 },
    reasons: [{ type: String }],
    events: [{ type: String }],
    evidence: [{ type: String }],
    dedupeKey: { type: String },
    outcome: {
      type: String,
      enum: ["confirmed_benign", "policy_violation", "confirmed_malicious"],
    },
    actions: [
      {
        action: String,
        actorId: String,
        reason: String,
        at: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    aiSummary: {
      summary: String,
      topReasons: [String],
      timelineNarrative: String,
      updatedAt: Date,
    },
  },
  { timestamps: true, collection: "cases" }
);

caseSchema.index({ org_id: 1, status: 1, createdAt: -1 });
caseSchema.index({ dedupeKey: 1 });

export default model("Case", caseSchema);
