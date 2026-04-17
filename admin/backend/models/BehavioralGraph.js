import mongoose from "mongoose";

const graphNodeSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true },
    employeeName: { type: String, default: "Unknown" },
    currentItsScore: { type: Number, default: 0 },
    sessionId: { type: String, default: "" },
    featuresSnapshot: {
      clipboardCopyCount: { type: Number, default: 0 },
      usbInsertionEvents: { type: Number, default: 0 },
      applicationSwitchFreq: { type: Number, default: 0 },
      terminalOpenFlag: { type: Boolean, default: false },
      keystrokesPerMinute: { type: Number, default: 0 },
      fileCopyCount: { type: Number, default: 0 },
      afterHoursFlag: { type: Boolean, default: false },
      idleTimeRatio: { type: Number, default: 0 },
    },
  },
  { _id: false },
);

const graphEdgeSchema = new mongoose.Schema(
  {
    employeeA: { type: String, required: true },
    employeeB: { type: String, required: true },
    correlationType: { type: String, default: "TEMPORAL_ALIGNMENT" },
    correlationStrength: { type: Number, default: 0 },
    collusionScore: { type: Number, default: 0 },
    patternFlags: { type: [String], default: [] },
    evidenceFields: { type: [String], default: [] },
    timeOffsetSeconds: { type: Number, default: 0 },
    correlation: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false },
);

const collusionGroupSchema = new mongoose.Schema(
  {
    groupId: { type: String, required: true },
    employeeIds: { type: [String], default: [] },
    groupCollusionScore: { type: Number, default: 0 },
    dominantPattern: { type: String, default: "TEMPORAL_ALIGNMENT" },
    alertFired: { type: Boolean, default: false },
  },
  { _id: false },
);

const behavioralGraphSchema = new mongoose.Schema(
  {
    snapshotId: { type: String, required: true, unique: true, index: true },
    timestamp: { type: Date, default: Date.now, index: true },
    windowMinutes: { type: Number, default: 5 },
    nodes: { type: [graphNodeSchema], default: [] },
    edges: { type: [graphEdgeSchema], default: [] },
    collusionGroups: { type: [collusionGroupSchema], default: [] },
  },
  {
    collection: "behavioralGraph",
    versionKey: false,
  },
);

behavioralGraphSchema.index({ timestamp: -1 });
behavioralGraphSchema.index({ "collusionGroups.groupCollusionScore": -1 });

export default mongoose.models.BehavioralGraph || mongoose.model("BehavioralGraph", behavioralGraphSchema);

