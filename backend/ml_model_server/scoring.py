import json
import math
from pathlib import Path
from typing import Dict


BASE_DIR = Path(__file__).resolve().parent
WEIGHTS_PATH = BASE_DIR / "config" / "scoring_weights.json"


def load_scoring_weights(path: Path = WEIGHTS_PATH) -> Dict[str, float]:
    if not path.exists():
        return {"supervised": 0.7, "anomaly": 0.2, "baseline_dev": 0.1, "rules": 0.0}
    with open(path, "r", encoding="utf-8") as f:
        payload = json.load(f)
    weights = payload.get("weights", {})
    return {
        "supervised": float(weights.get("supervised", 0.7)),
        "anomaly": float(weights.get("anomaly", 0.2)),
        "baseline_dev": float(weights.get("baseline_dev", 0.1)),
        "rules": float(weights.get("rules", 0.0)),
    }


def sigmoid(x: float) -> float:
    x = max(-60.0, min(60.0, x))
    return 1.0 / (1.0 + math.exp(-x))


def rules_score(features: Dict[str, float]) -> float:
    score = 0.0
    if float(features.get("suspicious_devices", 0.0)) > 0:
        score += 0.35
    if float(features.get("anomaly_score", 0.0)) >= 0.8:
        score += 0.35
    if float(features.get("presence_status", 1.0)) <= 0.0:
        score += 0.15
    if float(features.get("copy_paste_count", 0.0)) > 350:
        score += 0.15
    return min(1.0, score)


def combine_scores(
    supervised: float,
    anomaly: float,
    baseline_dev: float,
    rules: float,
    weights: Dict[str, float],
    no_suspicious_cap: float = 0.3,
) -> Dict[str, float]:
    linear = (
        weights["supervised"] * supervised
        + weights["anomaly"] * anomaly
        + weights["baseline_dev"] * baseline_dev
        + weights["rules"] * rules
    )
    combined = sigmoid((linear - 0.5) * 4.0)

    if rules <= 0.01 and baseline_dev <= 0.2 and supervised <= 0.35 and anomaly <= 0.35:
        combined = min(combined, no_suspicious_cap)

    combined = max(0.0, min(1.0, combined))
    return {
        "final_score": round(combined, 4),
        "components": {
            "supervised": round(supervised, 4),
            "anomaly": round(anomaly, 4),
            "baseline": round(baseline_dev, 4),
            "rules": round(rules, 4),
        },
        "linear_score": round(linear, 4),
    }
