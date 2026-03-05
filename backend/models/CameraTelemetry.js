import { Schema, model } from "mongoose";

const cameraTelemetrySchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true, index: true },
    sessionId: { type: String, default: "" },
    timestamp: { type: Date, default: Date.now, index: true },
    source: { type: String, default: "camera-service" },
    payload: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "camera_telemetry" }
);

export default model("CameraTelemetry", cameraTelemetrySchema);
