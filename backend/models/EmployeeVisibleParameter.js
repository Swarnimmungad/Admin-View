import { Schema, model } from "mongoose";

const employeeVisibleParameterSchema = new Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true, index: true },
    group: { type: String, default: "behavior", trim: true },
    unit: { type: String, default: "" },
    employeeId: { type: String, default: null, index: true },
    role: { type: String, default: null, index: true },
  },
  { timestamps: true }
);

employeeVisibleParameterSchema.index(
  { key: 1, employeeId: 1, role: 1 },
  { unique: false }
);

export default model("EmployeeVisibleParameter", employeeVisibleParameterSchema);

