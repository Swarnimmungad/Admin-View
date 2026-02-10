import { Schema, model } from "mongoose";

const userRoleSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
    roleId: { type: Schema.Types.ObjectId, ref: "Role", required: true },
  },
  { timestamps: true, collection: "user_roles" }
);

userRoleSchema.index({ userId: 1, roleId: 1 }, { unique: true });

export default model("UserRole", userRoleSchema);
