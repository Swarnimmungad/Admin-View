import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from feature_pipeline import load_feature_schema, vectorize_features


def test_stable_feature_ordering():
    schema = load_feature_schema()
    payload = {
        "typing_speed": 88,
        "mouse_speed": 320,
        "session_duration": 45,
    }
    ordered_dict, _, _ = vectorize_features(payload, schema)
    assert list(ordered_dict.keys()) == schema["ordered_features"]


def test_missing_features_use_defaults():
    schema = load_feature_schema()
    payload = {"typing_speed": 70}
    ordered_dict, missing, unknown = vectorize_features(payload, schema)
    assert "typing_speed" not in missing
    assert "mouse_speed" in missing
    assert unknown == []
    assert ordered_dict["mouse_speed"] == schema["features"]["mouse_speed"]["default"]


def test_unknown_features_are_ignored():
    schema = load_feature_schema()
    payload = {"typing_speed": 70, "some_new_feature": 999}
    ordered_dict, _, unknown = vectorize_features(payload, schema)
    assert "some_new_feature" in unknown
    assert "some_new_feature" not in ordered_dict


def test_nested_tracking_payload_mapping():
    schema = load_feature_schema()
    payload = {
        "keystrokeDynamics": {"typingSpeed": 50},
        "mouseMovement": {"speed": 200},
        "sessionData": {"duration": 35},
    }
    ordered_dict, _, _ = vectorize_features(payload, schema)
    assert ordered_dict["typing_speed"] == 50
    assert ordered_dict["mouse_speed"] == 200
    assert ordered_dict["session_duration"] == 35
