import { Schema, model } from "mongoose";

const accessReasonSchema = new Schema(
  {
    adminId: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, required: true },
    reason: { type: String, required: true },
  },
  { timestamps: true, collection: "access_reasons" }
);

accessReasonSchema.index({ adminId: 1, createdAt: -1 });

export default model("AccessReason", accessReasonSchema);
