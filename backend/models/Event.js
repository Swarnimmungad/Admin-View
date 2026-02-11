import { Schema, model } from "mongoose";

const eventSchema = new Schema(
  {
    event_id: { type: String, required: true, unique: true },
    org_id: String,
    user_id: String,
    device_id: String,
    ts: { type: Date, default: Date.now },
    event_type: String,
    severity: String,
    app_name: String,
    window_title: String,
    file_action: {
      op: String,
      ext: String,
      size_mb: Number,
      path_hash: String,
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
    },
    snapshot: {
      present: Boolean,
      artifact_id: String,
      safe_signals: {
        source: String,
        postureConcern: Boolean,
        phoneLikeObject: Boolean,
        multiplePersonsNearScreen: Boolean,
        confidence: {
          postureConcern: Number,
          phoneLikeObject: Number,
          multiplePersonsNearScreen: Number,
        },
      },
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

export default model("Event", eventSchema);
