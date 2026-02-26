import { Schema, model } from "mongoose";

const agentTelemetrySchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    sessionId: { type: String, default: "" },
    deviceId: { type: String, default: "" },
    timestamp: { type: Date, default: Date.now, index: true },
    eventType: { type: String, required: true },
    source: { type: String, default: "desktop-agent" },
    payload: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "agent_telemetry" }
);

export default model("AgentTelemetry", agentTelemetrySchema);
