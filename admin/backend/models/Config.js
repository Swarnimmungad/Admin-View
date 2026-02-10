import { Schema, model } from "mongoose";

const configSchema = new Schema(
  {
    scope: {
      type: String,
      enum: ["global", "org", "group", "user"],
      default: "global",
    },
    scopeId: { type: String, default: "global" },
    config: { type: Schema.Types.Mixed, required: true },
    updatedBy: String,
  },
  { timestamps: true, collection: "configs" }
);

configSchema.index({ scope: 1, scopeId: 1 }, { unique: true });

export default model("Config", configSchema);
