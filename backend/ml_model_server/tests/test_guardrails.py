import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from ml_model_server import LOW_RISK_CAP, predict_single
import ml_model_server


def test_its_score_always_in_probability_range():
    payload = {"employeeId": "emp-range", "typing_speed": 9999, "mouse_speed": 9999, "session_duration": 9999}
    out = predict_single(payload)
    assert 0.0 <= out["its_score"] <= 1.0


def test_guardrail_caps_minimal_activity():
    payload = {
        "employeeId": "emp-minimal",
        "typing_speed": 0,
        "mouse_speed": 0,
        "usb_data_volume": 0,
        "file_access_frequency": 0,
        "session_duration": 1,
        "copy_paste_count": 0,
        "presence_status": 1,
        "suspicious_devices": 0,
        "anomaly_score": 0.0,
    }
    out = predict_single(payload)
    assert out["its_score"] <= LOW_RISK_CAP + 1e-6


def test_unknown_features_reduce_confidence_and_warn():
    payload = {
        "employeeId": "emp-unknown",
        "typing_speed": 10,
        "mouse_speed": 30,
        "unknown_metric_1": 999,
        "unknown_metric_2": 111,
    }
    out = predict_single(payload)
    assert out["unknown_features_count"] > 0
    assert out["confidence"] < 0.99
    assert "unknown_features_present" in out["warnings"]


def test_minimal_activity_with_unknowns_still_low():
    payload = {
        "employeeId": "emp-minimal-unknown",
        "typing_speed": 0,
        "mouse_speed": 0,
        "session_duration": 1,
        "copy_paste_count": 0,
        "presence_status": 1,
        "suspicious_devices": 0,
        "anomaly_score": 0,
        "unknown_blob_field": 12345,
    }
    out = predict_single(payload)
    assert out["its_score"] <= LOW_RISK_CAP + 1e-6


def test_anomaly_only_cannot_push_to_high_without_triggers():
    original = ml_model_server._predict_anomaly
    try:
        ml_model_server._predict_anomaly = lambda _frame: 0.99
        payload = {
            "employeeId": "emp-anomaly-only",
            "typing_speed": 0,
            "mouse_speed": 0,
            "usb_data_volume": 0,
            "file_access_frequency": 0,
            "session_duration": 1,
            "copy_paste_count": 0,
            "presence_status": 1,
            "suspicious_devices": 0,
            "anomaly_score": 0.0,
        }
        out = predict_single(payload)
        assert out["its_score"] <= LOW_RISK_CAP + 1e-6
    finally:
        ml_model_server._predict_anomaly = original
