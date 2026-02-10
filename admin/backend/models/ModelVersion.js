import { Schema, model } from "mongoose";

const modelVersionSchema = new Schema(
  {
    version: { type: String, required: true, unique: true },
    description: String,
    active: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "model_versions" }
);

export default model("ModelVersion", modelVersionSchema);
