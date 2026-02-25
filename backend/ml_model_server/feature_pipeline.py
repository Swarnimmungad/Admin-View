import json
from pathlib import Path
from typing import Any, Dict, List, Tuple


BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "features" / "feature_schema_v1.json"


def load_feature_schema(path: Path = SCHEMA_PATH) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        schema = json.load(f)
    return schema


def _to_float(value: Any, default: float) -> float:
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if value is None:
        return float(default)
    try:
        return float(value)
    except Exception:
        return float(default)


def _extract_from_tracking_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "typing_speed": payload.get("keystrokeDynamics", {}).get("typingSpeed"),
        "mouse_speed": payload.get("mouseMovement", {}).get("speed"),
        "usb_data_volume": payload.get("externalDeviceActivity", {}).get("usbDataVolume"),
        "file_access_frequency": payload.get("fileSystemActivity", {}).get("accessFrequency"),
        "session_duration": payload.get("sessionData", {}).get("duration"),
        "copy_paste_count": payload.get("systemUsage", {}).get("copyPasteActivity"),
        "presence_status": 1 if payload.get("cameraIntegration", {}).get("userPresent", True) else 0,
        "suspicious_devices": len(payload.get("externalDeviceActivity", {}).get("suspiciousDevices", []) or []),
        "anomaly_score": payload.get("visualMonitoring", {}).get("contentRiskScore"),
    }


def map_input_to_feature_dict(payload: Dict[str, Any], ordered_features: List[str]) -> Dict[str, Any]:
    if any(k in payload for k in ordered_features):
        return dict(payload)
    return _extract_from_tracking_payload(payload)


def vectorize_features(
    payload_or_features: Dict[str, Any],
    schema: Dict[str, Any],
) -> Tuple[Dict[str, float], List[str], List[str]]:
    ordered = schema["ordered_features"]
    spec = schema["features"]

    source_features = map_input_to_feature_dict(payload_or_features, ordered)
    missing_features: List[str] = []
    unknown_features: List[str] = [k for k in source_features.keys() if k not in set(ordered)]

    ordered_dict: Dict[str, float] = {}
    for feature in ordered:
        feature_cfg = spec[feature]
        default = feature_cfg.get("default", 0.0)
        min_val = feature_cfg.get("min")
        max_val = feature_cfg.get("max")
        raw = source_features.get(feature, None)
        if raw is None:
            missing_features.append(feature)
        value = _to_float(raw, default)

        if min_val is not None and value < float(min_val):
            value = float(min_val)
        if max_val is not None and value > float(max_val):
            value = float(max_val)

        ordered_dict[feature] = value

    return ordered_dict, missing_features, unknown_features

