import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from scoring import combine_scores, rules_score


def test_rules_score_bounds():
    score = rules_score(
        {
            "suspicious_devices": 1,
            "anomaly_score": 0.9,
            "presence_status": 0,
            "copy_paste_count": 500,
        }
    )
    assert 0.0 <= score <= 1.0


def test_guardrail_caps_low_risk():
    weights = {"supervised": 0.7, "anomaly": 0.2, "baseline_dev": 0.1, "rules": 0.0}
    out = combine_scores(supervised=0.2, anomaly=0.2, baseline_dev=0.1, rules=0.0, weights=weights, no_suspicious_cap=0.3)
    assert out["final_score"] <= 0.3


def test_combined_score_contains_components():
    weights = {"supervised": 0.7, "anomaly": 0.2, "baseline_dev": 0.1, "rules": 0.0}
    out = combine_scores(supervised=0.8, anomaly=0.7, baseline_dev=0.4, rules=0.5, weights=weights)
    assert "components" in out
    assert out["components"]["supervised"] == 0.8
