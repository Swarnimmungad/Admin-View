import { Schema, model } from "mongoose";

const threatAnalyticsSchema = new Schema(
  {
    // Employee reference (from main database)
    employeeId: {
      type: String,
      required: true,
      index: true,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      index: true,
    },

    // Analytics time window
    analysisWindow: {
      type: String,
      enum: ["hourly", "daily", "weekly", "monthly"],
      required: true,
    },

    windowStart: {
      type: Date,
      required: true,
    },

    windowEnd: {
      type: Date,
      required: true,
    },

    // Aggregated threat metrics
    threatMetrics: {
      averageITSScore: {
        type: Number,
        min: 0,
        max: 1,
      },
      maxITSScore: {
        type: Number,
        min: 0,
        max: 1,
      },
      totalAlerts: Number,
      highRiskSessions: Number,
      totalSessions: Number,
      dataPointsAnalyzed: Number,
    },

    // Behavioral patterns
    behavioralPatterns: {
      typingAnomalies: Number,
      mouseAnomalies: Number,
      fileAccessAnomalies: Number,
      timePatternAnomalies: Number,
    },

    // Risk factors summary
    topRiskFactors: [
      {
        factor: String,
        frequency: Number,
        averageImpact: Number,
      },
    ],

    // Trend analysis
    trendAnalysis: {
      riskTrend: {
        type: String,
        enum: ["increasing", "decreasing", "stable", "volatile"],
      },
      confidenceLevel: {
        type: Number,
        min: 0,
        max: 1,
      },
    },

    // Metadata
    processedAt: {
      type: Date,
      default: Date.now,
    },

    dataSource: {
      type: String,
      default: "main-tracking-system",
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for efficient querying
threatAnalyticsSchema.index({
  employeeId: 1,
  analysisWindow: 1,
  windowStart: -1,
});

export default model("ThreatAnalytics", threatAnalyticsSchema);
