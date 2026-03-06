import { Schema, model } from "mongoose";

const workflowEventSchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    sessionId: { type: String, required: true },
    timestamp: { type: Number, required: true },
    detectedWorkflow: { type: String, required: true },
    riskIndicators: [{ type: String }],
    confidenceScore: { type: Number, min: 0, max: 1 },
    frameDescription: { type: String, default: "" },
    moodSignal: {
      dominantEmotion: { type: String, default: "" },
      stressIndicator: { type: Number, min: 0, max: 1 },
      engagementLevel: { type: Number, min: 0, max: 1 },
      anomalyFlag: { type: Boolean, default: false },
    },
  },
  { timestamps: true, collection: "workflow_events" }
);

workflowEventSchema.index({ employeeId: 1, timestamp: -1 });

export default model("WorkflowEvent", workflowEventSchema);
