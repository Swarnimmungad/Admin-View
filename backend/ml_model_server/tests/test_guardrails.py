import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from ml_model_server import LOW_RISK_CAP, predict_single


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
