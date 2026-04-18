import mongoose from "mongoose";

const nlQueryLogSchema = new mongoose.Schema(
  {
    adminId: { type: String, default: "unknown", index: true },
    question: { type: String, required: true },
    queryExplanation: { type: String, default: "" },
    resultCount: { type: Number, default: 0 },
    executedAt: { type: Date, default: Date.now, index: true },
    answeredSuccessfully: { type: Boolean, default: false },
  },
  { collection: "nlQueryLogs", timestamps: true },
);

export default mongoose.models.NLQueryLog || mongoose.model("NLQueryLog", nlQueryLogSchema);
