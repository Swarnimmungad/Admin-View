import mongoose from "mongoose";

const collusionAlertSchema = new mongoose.Schema(
  {
    alertId: { type: String, required: true, unique: true, index: true },
    timestamp: { type: Date, default: Date.now, index: true },
    employeeIds: { type: [String], default: [] },
    employeeNames: { type: [String], default: [] },
    groupCollusionScore: { type: Number, default: 0 },
    dominantPattern: { type: String, default: "TEMPORAL_ALIGNMENT" },
    snapshotId: { type: String, required: true, index: true },
    edgeSummary: { type: [mongoose.Schema.Types.Mixed], default: [] },
    groqNarrative: { type: String, default: "" },
    emailSent: { type: Boolean, default: false },
    resolvedByAdmin: { type: Boolean, default: false, index: true },
    resolvedAt: { type: Date, default: null },
  },
  {
    collection: "collusionAlerts",
    versionKey: false,
  },
);

collusionAlertSchema.index({ timestamp: -1, resolvedByAdmin: 1 });
collusionAlertSchema.index({ employeeIds: 1, timestamp: -1 });

export default mongoose.models.CollusionAlert || mongoose.model("CollusionAlert", collusionAlertSchema);

