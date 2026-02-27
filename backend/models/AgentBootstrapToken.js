import { Schema, model } from "mongoose";

const agentBootstrapTokenSchema = new Schema(
  {
    employeeId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true, index: true },
    agentToken: { type: String, required: true },
    tokenHash: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: "agent_bootstrap_tokens" }
);

agentBootstrapTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
agentBootstrapTokenSchema.index({ employeeId: 1, deviceId: 1, expiresAt: -1 });

export default model("AgentBootstrapToken", agentBootstrapTokenSchema);
