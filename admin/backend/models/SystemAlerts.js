import { Schema, model } from "mongoose";

const systemAlertsSchema = new Schema(
  {
    alertId: {
      type: String,
      unique: true,
      required: true,
    },

    // Alert classification
    severity: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      required: true,
    },

    category: {
      type: String,
      enum: [
        "high-its-score",
        "behavioral-anomaly",
        "suspicious-activity",
        "data-exfiltration",
        "unauthorized-access",
        "system-breach",
        "admin-message",
      ],
      required: true,
    },

    // Employee and session info
    employeeId: {
      type: String,
      required: true,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      index: true,
    },

    employeeName: String,
    department: String,
    sessionId: String,

    // Alert details
    title: {
      type: String,
      required: true,
    },

    description: {
      type: String,
      required: true,
    },

    triggerData: {
      itsScore: Number,
      riskFactors: [String],
      anomalousParameters: [String],
      confidence: {
        type: Number,
        min: 0,
        max: 1,
      },
    },

    // Alert status
    status: {
      type: String,
      enum: ["new", "investigating", "resolved", "false-positive"],
      default: "new",
    },

    // Investigation tracking
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
    },

    investigationNotes: [String],

    resolution: {
      action: String,
      outcome: String,
      resolvedAt: Date,
      resolvedBy: {
        type: Schema.Types.ObjectId,
        ref: "AdminUser",
      },
    },

    // System metadata
    detectedAt: {
      type: Date,
      default: Date.now,
    },

    source: {
      type: String,
      default: "threatguard-ai",
    },
  },
  {
    timestamps: true,
  }
);

// Index for efficient alert queries
systemAlertsSchema.index({ severity: -1, detectedAt: -1 });
systemAlertsSchema.index({ employeeId: 1, detectedAt: -1 });
systemAlertsSchema.index({ status: 1, severity: -1 });

export default model("SystemAlert", systemAlertsSchema);
