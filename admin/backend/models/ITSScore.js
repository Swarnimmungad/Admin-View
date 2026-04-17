import mongoose from "mongoose";

const itsScoreSchema = new mongoose.Schema(
  {
    eventId: { type: String, index: true },
    employeeId: { type: String, required: true, index: true },
    sessionId: { type: String, default: "" },
    its_score: { type: Number, required: true, min: 0, max: 1 },
    itsScoreFinal: { type: Number, min: 0, max: 1, default: null },
    collusionBoost: { type: Number, min: 0, max: 1, default: 0 },
    breach: { type: Boolean, default: false },
    features: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  {
    collection: "itsScores",
    timestamps: true,
  },
);

export default mongoose.models.ITSScore || mongoose.model("ITSScore", itsScoreSchema);
