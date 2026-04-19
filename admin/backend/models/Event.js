import { Schema, model } from "mongoose";

const eventSchema = new Schema(
  {
    event_id: { type: String, required: true, unique: true },
    org_id: { type: String, default: "default" },
    user_id: { type: String },
    device_id: { type: String },
    ts: { type: Date, default: Date.now },
    event_type: String,
    severity: String,
    app_name: String,
    window_title: String,
    file_action: {
      op: String,
      name: String,
      ext: String,
      directory_class: String,
      size_bucket: String,
      size_mb: Number,
      path_hash: String,
      sensitive_match: Boolean,
      matched_keyword: String,
      suspicious_activity: Boolean,
      count: Number,
      compression_spike: Number,
    },
    network: {
      dest_domain: String,
      dest_ip: String,
      bytes_out: Number,
    },
    usb: {
      inserted: Boolean,
      bytes_written: Number,
    },
    process: {
      name: String,
      cmdline_hash: String,
      command_preview: String,
      command_risk: String,
      command_blocked: Boolean,
      matched_rules: [String],
      pid: Number,
      parent_process: String,
      lifecycle_event: String,
    },
    snapshot: {
      present: Boolean,
      artifact_id: String,
    },
    ocr: {
      keywords: [
        {
          word: String,
          count: Number,
          confidence: Number,
          _id: false,
        },
      ],
      triggered_by: String,
      ran: Boolean,
    },
    rule_signals: [
      {
        code: String,
        severity: String,
        details: Schema.Types.Mixed,
        _id: false,
      },
    ],
  },
  { timestamps: true, collection: "events" }
);

eventSchema.index({ user_id: 1, ts: -1 });
eventSchema.index({ org_id: 1, ts: -1 });

export default model("Event", eventSchema);
