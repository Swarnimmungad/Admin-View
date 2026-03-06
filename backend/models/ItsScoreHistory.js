import { Schema, model } from "mongoose";

const itsScoreHistorySchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    sessionId: { type: String, default: "" },
    itsScore: { type: Number, required: true, min: 0, max: 1 },
    shift: { type: String, default: "" },
    dayOfWeek: { type: Number, min: 0, max: 6 },
    triggers: [{ type: String }],
    recordedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true, collection: "its_score_history" }
);

itsScoreHistorySchema.index({ employeeId: 1, recordedAt: -1 });

export default model("ItsScoreHistory", itsScoreHistorySchema);
