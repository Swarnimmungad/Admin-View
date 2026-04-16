import mongoose from "mongoose";

const guardModeEventSchema = new mongoose.Schema(
  {
    employeeId: { type: String, default: "" },
    employeeName: { type: String, default: "" },
    eventType: { type: String, required: true, index: true },
    itsScoreAtEvent: { type: Number, default: 0 },
    sessionId: { type: String, default: "" },
    timestamp: { type: Date, default: Date.now, index: true },
    emailSent: { type: Boolean, default: false },
    shutdownTriggered: { type: Boolean, default: false },
    geminiScreenLabel: { type: String, default: "" },
    groqSummary: { type: String, default: "" },
  },
  {
    collection: "guardModeEvents",
    versionKey: false,
  },
);

guardModeEventSchema.index({ employeeId: 1, timestamp: -1 });

export default mongoose.models.GuardModeEvent || mongoose.model("GuardModeEvent", guardModeEventSchema);
