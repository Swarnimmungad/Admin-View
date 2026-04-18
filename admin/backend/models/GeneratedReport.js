import mongoose from "mongoose";

const generatedReportSchema = new mongoose.Schema(
  {
    reportId: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    sessionId: { type: String, required: true, index: true },
    generatedAt: { type: Date, default: Date.now, index: true },
    generatedBy: { type: String, default: "system" },
    fileSizeKb: { type: Number, default: 0 },
    classification: { type: String, enum: ["CONFIDENTIAL", "INTERNAL"], default: "CONFIDENTIAL" },
    options: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { collection: "generatedReports", timestamps: true },
);

export default mongoose.models.GeneratedReport || mongoose.model("GeneratedReport", generatedReportSchema);
