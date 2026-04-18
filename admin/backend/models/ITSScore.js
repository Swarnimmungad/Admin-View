import mongoose from "mongoose";

const itsScoreSchema = new mongoose.Schema(
  {
    eventId: { type: String, index: true },
    employeeId: { type: String, required: true, index: true },
    sessionId: { type: String, default: "" },
    its_score: { type: Number, required: true, min: 0, max: 1 },
    itsScoreRaw: { type: Number, min: 0, max: 1, default: null },
    itsScoreFinal: { type: Number, min: 0, max: 1, default: null },
    phoneBoost: { type: Number, min: 0, max: 1, default: 0 },
    headPoseBoost: { type: Number, min: 0, max: 1, default: 0 },
    headPoseData: { type: mongoose.Schema.Types.Mixed, default: {} },
    collusionBoost: { type: Number, min: 0, max: 1, default: 0 },
    zeroDayBoost: { type: Number, min: 0, max: 1, default: 0 },
    zeroDayResult: { type: mongoose.Schema.Types.Mixed, default: {} },
    dnaBoost: { type: Number, min: 0, max: 1, default: 0 },
    dnaResult: { type: mongoose.Schema.Types.Mixed, default: {} },
    browserExfilBoost: { type: Number, min: 0, max: 1, default: 0 },
    browserExfilData: { type: mongoose.Schema.Types.Mixed, default: {} },
    keystrokeDNA: { type: mongoose.Schema.Types.Mixed, default: {} },
    features: { type: mongoose.Schema.Types.Mixed, default: {} },
    breach: { type: Boolean, default: false },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  {
    collection: "itsScores",
    timestamps: true,
  },
);

export default mongoose.models.ITSScore || mongoose.model("ITSScore", itsScoreSchema);
