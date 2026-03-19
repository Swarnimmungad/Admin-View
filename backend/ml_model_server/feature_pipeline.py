import json
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple


BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "features" / "feature_schema_v1.json"


def load_feature_schema(path: Path = SCHEMA_PATH) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _to_float(value: Any, default: float) -> float:
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if value is None:
        return float(default)
    try:
        return float(value)
    except Exception:
        return float(default)


def _clip(value: float, minimum: float | None, maximum: float | None) -> float:
    if minimum is not None and value < minimum:
        value = minimum
    if maximum is not None and value > maximum:
        value = maximum
    return value


def _to_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except Exception:
        return None


def _risk_label_to_score(value: Any) -> float:
    if isinstance(value, (int, float)):
        return _clip(float(value), 0.0, 1.0)
    mapping = {
        "safe": 0.0,
        "low_risk": 0.33,
        "moderate_risk": 0.67,
        "medium_risk": 0.67,
        "high_risk": 1.0,
    }
    return mapping.get(str(value or "").strip().lower(), 0.0)


def _extract_from_feature_vector(payload: Dict[str, Any], ordered_features: List[str]) -> Dict[str, Any]:
    for key in ("features", "featureVector", "feature_vector", "features20"):
        value = payload.get(key)
        if isinstance(value, list) and len(value) == len(ordered_features):
            return {feature: value[idx] for idx, feature in enumerate(ordered_features)}
    return {}


def _extract_from_tracking_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    behavior = payload.get("behavior", {}) or {}
    key = payload.get("keystrokeDynamics", {}) or {}
    mouse = payload.get("mouseMovement", {}) or {}
    files = payload.get("fileSystemActivity", {}) or {}
    external = payload.get("externalDeviceActivity", {}) or {}
    visual = payload.get("visualMonitoring", {}) or {}
    camera = payload.get("cameraIntegration", {}) or {}
    session = payload.get("sessionData", {}) or {}
    system_usage = payload.get("systemUsage", {}) or {}
    context = payload.get("context", {}) or {}

    typing_speed = (
        behavior.get("typingSpeed")
        or key.get("typingSpeed")
        or 48.0
    )
    active_time = _to_float(session.get("activeTime"), 0.0)
    idle_time = _to_float(session.get("idleTime"), 0.0)
    total_time = max(1.0, active_time + idle_time)
    timestamp = _to_datetime(payload.get("timestamp") or session.get("loginTime"))
    day_name = str(context.get("dayOfWeek") or "").strip().lower()
    after_hours = 0
    weekend_flag = 0
    if timestamp is not None:
      after_hours = 1 if timestamp.hour < 7 or timestamp.hour >= 19 else 0
      weekend_flag = 1 if timestamp.weekday() >= 5 else 0
    if day_name in {"saturday", "sunday"}:
      weekend_flag = 1

    shortcut_count = _to_float(system_usage.get("shortcutUsage", {}).get("count"), 0.0)
    keystrokes = _to_float(behavior.get("keystrokes"), 0.0)
    backspace_ratio = 1.0 - _clip(_to_float(key.get("accuracyRate"), 0.95), 0.0, 1.0)
    special_key_rate = shortcut_count / max(1.0, keystrokes)
    app_switch_count = len(system_usage.get("applicationPatterns", []) or [])
    if app_switch_count == 0:
        app_switch_count = len(visual.get("applicationUsage", []) or [])
    session_minutes = max(_to_float(session.get("duration"), 0.0), 1.0)
    app_switch_freq = app_switch_count / max(session_minutes / 60.0, 1.0 / 60.0)
    browser_tab_changes = app_switch_count
    terminal_flag = 1 if any(
        keyword in str(visual.get("activeWindow") or "").lower()
        for keyword in ("terminal", "powershell", "cmd", "bash", "shell")
    ) else 0

    return {
        "keystrokes_per_min": max(0.0, keystrokes or (float(typing_speed) * 5.0)),
        "typing_speed_wpm": typing_speed,
        "backspace_ratio": backspace_ratio,
        "special_key_rate": special_key_rate,
        "paste_event_count": system_usage.get("copyPasteActivity") or behavior.get("copyPasteActivity") or 0,
        "app_switch_freq": app_switch_freq,
        "terminal_open_flag": terminal_flag,
        "usb_insert_events": external.get("usbConnections") or 0,
        "clipboard_copy_count": system_usage.get("copyPasteActivity") or behavior.get("copyPasteActivity") or 0,
        "browser_tab_changes": browser_tab_changes,
        "idle_time_ratio": idle_time / total_time,
        "after_hours_login": after_hours,
        "session_duration_min": session_minutes,
        "login_frequency": context.get("loginFrequency") or 1,
        "weekend_flag": weekend_flag,
        "screen_risk_score": visual.get("contentRiskScore") or payload.get("screen_risk_score") or 0,
        "mood_stress_score": payload.get("mood_stress_score") or camera.get("physicalBehaviorScore") or 0.2,
        "screen_share_flag": context.get("screenShareFlag") or 0,
        "window_focus_time": camera.get("eyeMovement", {}).get("screenTime") or behavior.get("focusScore") or 0.85,
        "screenshot_event_count": visual.get("screenshotCount") or 0,
    }


def _extract_from_agent_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    events = payload.get("events", []) or []
    aggregates = payload.get("aggregates", {}) or {}
    capabilities = payload.get("capabilities", {}) or {}
    session_started_at = _to_datetime(payload.get("sessionStartedAt"))
    elapsed_minutes = max(
        1.0,
        ((datetime.utcnow() - session_started_at).total_seconds() / 60.0)
        if session_started_at
        else 5.0,
    )

    event_count = lambda name: sum(1 for evt in events if evt.get("eventType") == name)
    app_switches = _to_float(aggregates.get("app_switches"), event_count("app_switch"))
    terminal_opens = _to_float(aggregates.get("terminal_opens"), event_count("terminal_detected"))
    usb_events = _to_float(aggregates.get("usb_events"), event_count("usb_activity"))
    screenshot_events = _to_float(
        payload.get("screenshot_event_count"),
        event_count("screenshot_capture") + event_count("screen_recording_detected"),
    )
    clipboard_events = event_count("clipboard_activity")
    camera_events = [evt for evt in events if evt.get("eventType") == "camera_risk"]
    latest_camera_payload = camera_events[-1].get("payload", {}) if camera_events else {}
    window_events = [evt for evt in events if evt.get("eventType") == "foreground_app"]
    latest_window_payload = window_events[-1].get("payload", {}) if window_events else {}

    active_seconds = _to_float(payload.get("active_seconds"), elapsed_minutes * 60.0 * 0.85)
    idle_seconds = _to_float(payload.get("idle_seconds"), max(0.0, elapsed_minutes * 60.0 - active_seconds))
    total_seconds = max(1.0, active_seconds + idle_seconds)

    return {
        "keystrokes_per_min": payload.get("keystrokes_per_min") or 65.0,
        "typing_speed_wpm": payload.get("typing_speed_wpm") or 48.0,
        "backspace_ratio": payload.get("backspace_ratio") or 0.05,
        "special_key_rate": payload.get("special_key_rate") or 0.02,
        "paste_event_count": payload.get("paste_event_count") or clipboard_events,
        "app_switch_freq": app_switches / max(elapsed_minutes / 60.0, 1.0 / 60.0),
        "terminal_open_flag": 1 if terminal_opens > 0 else 0,
        "usb_insert_events": usb_events,
        "clipboard_copy_count": payload.get("clipboard_copy_count") or clipboard_events,
        "browser_tab_changes": payload.get("browser_tab_changes") or app_switches,
        "idle_time_ratio": idle_seconds / total_seconds,
        "after_hours_login": payload.get("after_hours_login") or 0,
        "session_duration_min": payload.get("session_duration_min") or elapsed_minutes,
        "login_frequency": payload.get("login_frequency") or 1,
        "weekend_flag": payload.get("weekend_flag") or 0,
        "screen_risk_score": _risk_label_to_score(
            payload.get("screen_risk_score")
            or latest_camera_payload.get("risk_score")
            or 0.0
        ),
        "mood_stress_score": payload.get("mood_stress_score") or 0.2,
        "screen_share_flag": 1 if capabilities.get("screen_share_enabled") else 0,
        "window_focus_time": payload.get("window_focus_time") or latest_window_payload.get("focus_ratio") or 0.85,
        "screenshot_event_count": screenshot_events,
    }


def map_input_to_feature_dict(payload: Dict[str, Any], ordered_features: List[str]) -> Dict[str, Any]:
    if any(k in payload for k in ordered_features):
        return dict(payload)
    feature_vector = _extract_from_feature_vector(payload, ordered_features)
    if feature_vector:
        return feature_vector
    if "events" in payload or "aggregates" in payload:
        return _extract_from_agent_payload(payload)
    return _extract_from_tracking_payload(payload)


def vectorize_features(
    payload_or_features: Dict[str, Any],
    schema: Dict[str, Any],
) -> Tuple[Dict[str, float], List[str], List[str]]:
    ordered = schema["ordered_features"]
    spec = schema["features"]

    source_features = map_input_to_feature_dict(payload_or_features, ordered)
    ordered_set = set(ordered)
    missing_features: List[str] = []
    unknown_features: List[str] = [k for k in source_features.keys() if k not in ordered_set]

    ordered_dict: Dict[str, float] = {}
    for feature in ordered:
        cfg = spec[feature]
        default = cfg.get("default", 0.0)
        raw = source_features.get(feature)
        if raw is None:
            missing_features.append(feature)
        value = _to_float(raw, default)
        value = _clip(value, cfg.get("min"), cfg.get("max"))
        ordered_dict[feature] = value

    return ordered_dict, missing_features, unknown_features
