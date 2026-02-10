import { Schema, model } from "mongoose";

const permissionSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    description: { type: String, default: "" },
  },
  { timestamps: true, collection: "permissions" }
);

export default model("Permission", permissionSchema);
