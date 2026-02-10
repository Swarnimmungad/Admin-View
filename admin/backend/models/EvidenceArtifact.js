import { Schema, model } from "mongoose";

const evidenceArtifactSchema = new Schema(
  {
    artifactId: { type: String, required: true, unique: true },
    org_id: { type: String, default: "default" },
    user_id: { type: String },
    device_id: { type: String },
    event_id: { type: String },
    storagePath: String,
    mimeType: String,
    sizeBytes: Number,
    redacted: { type: Boolean, default: true },
    ocr: {
      keywords: [
        {
          word: String,
          count: Number,
          confidence: Number,
          _id: false,
        },
      ],
      triggered_by: String,
    },
    retentionUntil: Date,
  },
  { timestamps: true, collection: "evidence_artifacts" }
);

evidenceArtifactSchema.index({ user_id: 1, createdAt: -1 });
evidenceArtifactSchema.index({ event_id: 1 });

export default model("EvidenceArtifact", evidenceArtifactSchema);
