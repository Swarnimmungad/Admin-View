import { Schema, model } from "mongoose";

const evidenceArtifactSchema = new Schema(
  {
    orgId: { type: String, required: true },
    artifactId: { type: String, required: true, index: true },
    eventId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    deviceId: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    caseId: { type: Schema.Types.ObjectId, default: null },
    artifactType: {
      type: String,
      enum: ["REDACTED_THUMBNAIL"],
      default: "REDACTED_THUMBNAIL",
    },
    storagePath: { type: String, required: true },
    width: Number,
    height: Number,
    bytes: Number,
    contentHashSha256: String,
    redactionVersion: { type: String, default: "blur_v1" },
    retentionDeleteAt: Date,
    keywords: [
      {
        word: String,
        count: Number,
        avgConfidence: Number,
        _id: false,
      },
    ],
  },
  { timestamps: true, collection: "evidence_artifacts" }
);

evidenceArtifactSchema.index({ retentionDeleteAt: 1 });
evidenceArtifactSchema.index({ caseId: 1 });

export default model("EvidenceArtifact", evidenceArtifactSchema);
