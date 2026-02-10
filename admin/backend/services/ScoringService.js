import Event from "../models/Event.js";
import RiskScore from "../models/RiskScore.js";
import { defaultConfig } from "../config/defaultConfig.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };

const computeRuleScore = (signals = []) => {
  if (!signals.length) return 0;
  const maxRank = Math.max(
    ...signals.map((s) => severityRank[s.severity] || 1)
  );
  return clamp01(maxRank / 4);
};

const mean = (arr) => arr.reduce((a, b) => a + b, 0) / (arr.length || 1);

const std = (arr, m) => {
  const variance =
    arr.reduce((acc, v) => acc + Math.pow(v - m, 2), 0) / (arr.length || 1);
  return Math.sqrt(variance) || 1;
};

class ScoringService {
  constructor({ EventModel = Event, RiskScoreModel = RiskScore } = {}) {
    this.EventModel = EventModel;
    this.RiskScoreModel = RiskScoreModel;
  }

  async computeBaseline(userId, limit = 200) {
    const recent = await this.EventModel.find({ user_id: userId })
      .sort({ ts: -1 })
      .limit(limit)
      .lean();

    const bytes = recent.map((e) => e.network?.bytes_out || 0);
    const fileOps = recent.map((e) => e.file_action?.count || 0);
    const usb = recent.map((e) => e.usb?.bytes_written || 0);

    const bytesMean = mean(bytes);
    const fileMean = mean(fileOps);
    const usbMean = mean(usb);

    return {
      bytesMean,
      bytesStd: std(bytes, bytesMean),
      fileMean,
      fileStd: std(fileOps, fileMean),
      usbMean,
      usbStd: std(usb, usbMean),
    };
  }

  computeAnomaly(event, baseline) {
    const bytesZ = Math.abs(
      ((event.network?.bytes_out || 0) - baseline.bytesMean) /
        baseline.bytesStd
    );
    const fileZ = Math.abs(
      ((event.file_action?.count || 0) - baseline.fileMean) / baseline.fileStd
    );
    const usbZ = Math.abs(
      ((event.usb?.bytes_written || 0) - baseline.usbMean) / baseline.usbStd
    );

    const z = (bytesZ + fileZ + usbZ) / 3;
    return clamp01(z / 6);
  }

  async scoreEvent(event, config) {
    const cfg = config || defaultConfig;
    const baseline = await this.computeBaseline(event.user_id);
    const anomaly_score = this.computeAnomaly(event, baseline);
    const rule_score = computeRuleScore(event.rule_signals);
    const rf_score = clamp01(event.itsScore || event.rf_score || 0);
    const weights = cfg.ensemble?.weights || defaultConfig.ensemble.weights;
    const final_score = clamp01(
      rf_score * (weights.rf ?? 0.4) +
        anomaly_score * (weights.anomaly ?? 0.3) +
        rule_score * (weights.rules ?? 0.3)
    );

    const reasons = [];
    if (rf_score > 0.6) reasons.push("Supervised risk score elevated");
    if (anomaly_score > 0.6) reasons.push("Behavior deviates from baseline");
    if (rule_score > 0.6) reasons.push("High-severity DLP rule triggered");

    const risk = {
      score: final_score,
      rf_score,
      anomaly_score,
      rule_score,
      reasons: reasons.slice(0, 5),
      features: {
        baseline,
        bytes_out: event.network?.bytes_out || 0,
        file_ops: event.file_action?.count || 0,
        usb_bytes: event.usb?.bytes_written || 0,
      },
      model_version: cfg.model_version || "ensemble_v1",
    };

    await this.RiskScoreModel.create({
      org_id: event.org_id,
      user_id: event.user_id,
      device_id: event.device_id,
      window_start: event.ts,
      window_end: event.ts,
      ...risk,
    });

    return risk;
  }
}

export default ScoringService;
