import { Schema, model } from "mongoose";

const employeeBaselineSchema = new Schema(
  {
    employeeId: { type: String, required: true, unique: true, index: true },
    normalWorkflows: [{ type: String }],
    normalRiskIndicators: [{ type: String }],
    baselineItsScore: { type: Number, default: 0, min: 0, max: 1 },
    itsScoreStdDev: { type: Number, default: 0, min: 0 },
    shiftProfiles: [
      {
        shift: { type: String, default: "" },
        avgItsScore: { type: Number, default: 0, min: 0, max: 1 },
        commonWorkflows: [{ type: String }],
        sampleCount: { type: Number, default: 0, min: 0 },
        _id: false,
      },
    ],
    lastUpdated: { type: Date, default: Date.now },
    sampleCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: "employee_baselines" }
);

export default model("EmployeeBaseline", employeeBaselineSchema);
