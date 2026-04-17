import { Schema, model } from "mongoose";

const runSchema = new Schema(
  {
    orgId: { type: String, required: true },
    userId: { type: String, required: true },
    deviceId: { type: String, required: true },
    sessionId: { type: String, default: null, index: true },
    eventId: { type: String, required: true },
    triggerType: { type: String, required: true },
    frameType: {
      type: String,
      enum: ["screen", "webcam"],
      default: "screen",
    },
    rawUploadPath: { type: String, required: true },
    startedAt: { type: Date, default: Date.now },
    finishedAt: Date,
    status: { type: String, enum: ["ok", "error"], default: "ok" },
    rawDeletedAt: Date,
    ocrRan: { type: Boolean, default: false },
    keywords: [
      {
        word: String,
        count: Number,
        avgConfidence: Number,
        _id: false,
      },
    ],
    cvSignals: { type: Schema.Types.Mixed, default: {} },
    errorMessage: String,
  },
  { timestamps: true, collection: "screenshot_processing_runs" }
);

runSchema.index({ startedAt: 1 });
runSchema.index({ eventId: 1 });
runSchema.index({ userId: 1, sessionId: 1, frameType: 1, startedAt: -1 });

export default model("ScreenshotProcessingRun", runSchema);
