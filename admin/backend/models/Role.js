import { Schema, model } from "mongoose";

const roleSchema = new Schema(
  {
    name: { type: String, required: true, unique: true },
    description: { type: String, default: "" },
    permissions: [{ type: String }],
  },
  { timestamps: true, collection: "roles" }
);

export default model("Role", roleSchema);
