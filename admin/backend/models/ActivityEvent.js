import { Schema, model } from "mongoose";

const activityEventSchema = new Schema(
  {
    type: { type: String, default: "vision_analysis" },
    employeeId: { type: String, required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", index: true },
    sessionId: { type: String },
    fileName: String,
    filePath: String,
    capturedAt: Date,
    analysis: {
      faceCount: { type: Number, default: 0 },
      sameUser: { type: Boolean, default: false },
      matchScore: { type: Number, default: 0 },
    },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "activity_events" }
);

activityEventSchema.index({ employeeId: 1, timestamp: -1 });
activityEventSchema.index({ sessionId: 1, timestamp: -1 });

export default model("ActivityEvent", activityEventSchema);
