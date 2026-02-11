import { Schema, model } from "mongoose";

const runSchema = new Schema(
  {
    orgId: { type: String, required: true },
    userId: { type: String, required: true },
    deviceId: { type: String, required: true },
    eventId: { type: String, required: true },
    triggerType: { type: String, required: true },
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
    cvSignals: {
      source: { type: String, default: "heuristic" },
      postureConcern: { type: Boolean, default: false },
      phoneLikeObject: { type: Boolean, default: false },
      multiplePersonsNearScreen: { type: Boolean, default: false },
      confidence: {
        postureConcern: { type: Number, default: 0 },
        phoneLikeObject: { type: Number, default: 0 },
        multiplePersonsNearScreen: { type: Number, default: 0 },
      },
    },
    errorMessage: String,
  },
  { timestamps: true, collection: "screenshot_processing_runs" }
);

runSchema.index({ startedAt: 1 });
runSchema.index({ eventId: 1 });

export default model("ScreenshotProcessingRun", runSchema);
