from collections import defaultdict, deque
from datetime import datetime
import json
import logging
import math
import os
import threading
import time

from flask import Flask, jsonify, request
from kafka import KafkaConsumer, KafkaProducer
import pandas as pd

from baseline import BaselineTracker
from calibration import get_calibration_registry
from feature_pipeline import load_feature_schema, vectorize_features
from model_registry import ModelSelectionPolicy, SupervisedModelManager, load_anomaly_model, write_manifest
from scoring import combine_scores, load_scoring_weights, risk_band, rules_score


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logging.getLogger("kafka").setLevel(logging.WARNING)
logging.getLogger("werkzeug").setLevel(logging.WARNING)
LOG_LEVEL = os.getenv("LOG_LEVEL", "info").strip().lower()
NOISY_EVENTS = {
    "score_computed",
    "kafka_event_scored",
    "unknown_features_ignored",
}

app = Flask(__name__)

FEATURE_SCHEMA = load_feature_schema()
FEATURES = FEATURE_SCHEMA["ordered_features"]
FEATURE_SCHEMA_VERSION = FEATURE_SCHEMA["feature_schema_version"]
MODEL_VERSION = os.getenv("ML_MODEL_VERSION", "v2_catboost_ensemble")
SCORE_VERSION = os.getenv("ML_SCORE_VERSION", "v2_catboost_ensemble")
SHADOW_MODE = (os.getenv("SCORING_SHADOW_MODE", "true").lower() == "true")
EMA_ALPHA = float(os.getenv("ML_SCORE_EMA_ALPHA", "0.35"))
EMA_WINDOW = int(os.getenv("ML_SCORE_EMA_WINDOW", "10"))
MAX_MISSING_FEATURE_RATIO = float(os.getenv("ML_MAX_MISSING_RATIO", "0.45"))
MISSING_FEATURE_SCORE_CEILING = float(os.getenv("ML_MISSING_SCORE_CEILING", "0.4"))
DRIFT_THRESHOLD = float(os.getenv("ML_SCORE_DRIFT_THRESHOLD", "0.3"))
LOW_RISK_CAP = float(os.getenv("ML_LOW_RISK_CAP", "0.25"))

MODEL_POLICY = ModelSelectionPolicy()
SUPERVISED_MODELS = SupervisedModelManager(
    feature_schema_version=FEATURE_SCHEMA_VERSION,
    feature_names=FEATURES,
    policy=MODEL_POLICY,
)
CALIBRATION_REGISTRY = get_calibration_registry()
WEIGHTS = load_scoring_weights()
ANOMALY_MODEL = load_anomaly_model()

BASELINE_TRACKER = BaselineTracker(
    max_points=int(os.getenv("ML_BASELINE_MAX_POINTS", "5000")),
    windows_days=(
        int(os.getenv("ML_BASELINE_WINDOW_1_DAYS", "7")),
        int(os.getenv("ML_BASELINE_WINDOW_2_DAYS", "14")),
        int(os.getenv("ML_BASELINE_WINDOW_3_DAYS", "30")),
    ),
)
BASELINE_FEATURES = (
    "typing_speed",
    "mouse_speed",
    "file_access_frequency",
    "copy_paste_count",
    "session_duration",
    "anomaly_score",
    "suspicious_devices",
)

KAFKA_BROKERS = os.getenv("KAFKA_BROKERS", "localhost:9092")
KAFKA_REQUEST_TOPIC = os.getenv("KAFKA_REQUEST_TOPIC", "ml-its-requests")
KAFKA_RESPONSE_TOPIC = os.getenv("KAFKA_RESPONSE_TOPIC", "ml-its-responses")
KAFKA_GROUP_ID = os.getenv("KAFKA_CONSUMER_GROUP_ID", "adminview-ml-consumer")

PROCESS_METRICS = {
    "requests_total": 0,
    "records_total": 0,
    "catboost_requests": 0,
    "rf_requests": 0,
    "fallback_events": 0,
    "scoring_errors": 0,
    "missing_feature_total": 0,
    "unknown_feature_total": 0,
    "score_histogram": defaultdict(int),
}
FEATURE_STATS = defaultdict(lambda: {"count": 0, "sum": 0.0, "min": None, "max": None})
LAST_DRIFT_LOG_AT = None
DRIFT_LOG_EVERY = int(os.getenv("ML_DRIFT_LOG_EVERY", "100"))

EMPLOYEE_SCORE_HISTORY = defaultdict(lambda: deque(maxlen=max(EMA_WINDOW, 3)))
GLOBAL_SCORE_HISTORY = deque(maxlen=1500)

write_manifest(
    model_version=MODEL_VERSION,
    feature_schema_version=FEATURE_SCHEMA_VERSION,
    extra={
        "score_version": SCORE_VERSION,
        "model_policy": MODEL_POLICY.as_dict(),
        "weights": WEIGHTS,
        "calibrator_versions": CALIBRATION_REGISTRY.versions(),
        "shadow_mode": SHADOW_MODE,
    },
)

if SUPERVISED_MODELS.should_fail_fast():
    _msg = "Primary model enforcement is enabled but CatBoost is unavailable and fallback is disabled."
    logger.error(_msg)
    raise SystemExit(_msg)


def _risk_level(score: float):
    if score >= 0.85:
        return "critical"
    if score >= 0.7:
        return "high"
    if score >= 0.3:
        return "medium"
    return "low"


def _json_log(event: str, **kwargs):
    if LOG_LEVEL != "debug" and event in NOISY_EVENTS:
        return
    payload = {"ts": datetime.utcnow().isoformat() + "Z", "event": event, **kwargs}
    logger.info(json.dumps(payload, default=str))


def _bin(score: float):
    if score < 0.3:
        return "0.0-0.3"
    if score < 0.7:
        return "0.3-0.7"
    return "0.7-1.0"


def _distribution_stats():
    if len(GLOBAL_SCORE_HISTORY) < 5:
        return {"mean": 0.0, "std": 0.0}
    values = list(GLOBAL_SCORE_HISTORY)
    mean_val = sum(values) / len(values)
    variance = sum((v - mean_val) ** 2 for v in values) / len(values)
    return {"mean": mean_val, "std": math.sqrt(max(variance, 0.0))}


def _stabilize_score(employee_id: str, raw_score: float):
    history = EMPLOYEE_SCORE_HISTORY[employee_id]
    previous = history[-1] if history else raw_score
    ema = (EMA_ALPHA * raw_score) + ((1.0 - EMA_ALPHA) * previous)

    stats = _distribution_stats()
    smoothing_applied = False
    if stats["std"] > 0 and len(GLOBAL_SCORE_HISTORY) >= 30:
        deviation = abs(raw_score - stats["mean"])
        if deviation > DRIFT_THRESHOLD:
            ema = 0.6 * ema + 0.4 * previous
            smoothing_applied = True

    stabilized = max(0.0, min(1.0, ema))
    history.append(stabilized)
    GLOBAL_SCORE_HISTORY.append(stabilized)
    return stabilized, smoothing_applied


def _update_feature_stats(ordered_features):
    global LAST_DRIFT_LOG_AT
    for key, value in ordered_features.items():
        stat = FEATURE_STATS[key]
        val = float(value)
        stat["count"] += 1
        stat["sum"] += val
        stat["min"] = val if stat["min"] is None else min(stat["min"], val)
        stat["max"] = val if stat["max"] is None else max(stat["max"], val)

    if PROCESS_METRICS["records_total"] > 0 and PROCESS_METRICS["records_total"] % DRIFT_LOG_EVERY == 0:
        drift = {}
        for key, stat in FEATURE_STATS.items():
            drift[key] = {
                "count": stat["count"],
                "mean": round(stat["sum"] / max(1, stat["count"]), 4),
                "min": round(stat["min"], 4) if stat["min"] is not None else None,
                "max": round(stat["max"], 4) if stat["max"] is not None else None,
            }
        LAST_DRIFT_LOG_AT = datetime.utcnow().isoformat() + "Z"
        _json_log("feature_distribution_snapshot", records=PROCESS_METRICS["records_total"], summary=drift)


def _predict_anomaly(frame: pd.DataFrame):
    if ANOMALY_MODEL is None:
        return 0.0
    try:
        raw = float(ANOMALY_MODEL.decision_function(frame)[0])
        anomaly_score = 1.0 / (1.0 + math.exp(raw * 4.0))
        return max(0.0, min(1.0, anomaly_score))
    except Exception:
        return 0.0


def _entity_keys(payload_or_features):
    employee_id = (
        payload_or_features.get("employeeId")
        or payload_or_features.get("employee_id")
        or payload_or_features.get("userId")
        or "unknown-employee"
    )
    dept = payload_or_features.get("department") or payload_or_features.get("dept") or "global"
    role = payload_or_features.get("role") or "employee"
    peer_key = f"{dept}:{role}"
    return str(employee_id), str(peer_key)


def _top_risk_factors(ordered_dict, model_used, top_n=4):
    importances = SUPERVISED_MODELS.feature_importances(model_used=model_used)
    if importances is None:
        return []
    if hasattr(importances, "tolist"):
        importances = importances.tolist()
    if not isinstance(importances, (list, tuple)) or len(importances) < len(FEATURES):
        return []
    factors = []
    for idx, feature in enumerate(FEATURES):
        feature_meta = FEATURE_SCHEMA["features"].get(feature, {})
        max_val = float(feature_meta.get("max", 1.0) or 1.0)
        normalized = min(1.0, abs(float(ordered_dict.get(feature, 0.0))) / max(1.0, max_val))
        signed = float(importances[idx]) * normalized
        if signed == 0:
            continue
        factors.append(
            {
                "feature": feature,
                "contribution": round(abs(signed), 4),
                "direction": "up" if float(ordered_dict.get(feature, 0.0)) >= float(feature_meta.get("default", 0.0)) else "down",
            }
        )
    factors.sort(key=lambda item: item["contribution"], reverse=True)
    return factors[:top_n]


def _shadow_scores(frame: pd.DataFrame):
    if not SHADOW_MODE:
        return {}
    rf = None
    cat = None
    if SUPERVISED_MODELS.rf_loaded:
        try:
            rf_raw = float(SUPERVISED_MODELS._predict_with("rf", frame))
            rf = CALIBRATION_REGISTRY.calibrate("rf", rf_raw)
        except Exception:
            rf = None
    if SUPERVISED_MODELS.catboost_ready:
        try:
            cat_raw = float(SUPERVISED_MODELS._predict_with("catboost", frame))
            cat = CALIBRATION_REGISTRY.calibrate("catboost", cat_raw)
        except Exception:
            cat = None
    return {
        "rf": round(rf, 4) if rf is not None else None,
        "catboost": round(cat, 4) if cat is not None else None,
    }


def _suspicious_trigger_count(features):
    count = 0
    if float(features.get("suspicious_devices", 0.0)) > 0:
        count += 1
    if float(features.get("anomaly_score", 0.0)) >= 0.8:
        count += 1
    if float(features.get("presence_status", 1.0)) <= 0.0:
        count += 1
    if float(features.get("copy_paste_count", 0.0)) > 350:
        count += 1
    if float(features.get("usb_data_volume", 0.0)) > 50:
        count += 1
    return count


def _compute_confidence(missing_ratio, unknown_count, history_points, anomaly_available):
    confidence = 0.99
    reasons = []

    if missing_ratio > 0:
        confidence -= min(0.45, 0.45 * missing_ratio)
        reasons.append("missing_features")
    if unknown_count > 0:
        confidence -= min(0.25, 0.05 * unknown_count)
        reasons.append("unknown_features")
    if history_points < 5:
        confidence -= 0.2
        reasons.append("short_window")
    elif history_points < 15:
        confidence -= 0.1
        reasons.append("limited_history")
    if not anomaly_available:
        confidence -= 0.08
        reasons.append("anomaly_unavailable")

    return max(0.05, min(0.99, confidence)), reasons


def predict_single(payload_or_features):
    PROCESS_METRICS["records_total"] += 1
    request_id = payload_or_features.get("requestId") or payload_or_features.get("correlationId") or f"req-{datetime.utcnow().timestamp()}"
    ordered_dict, missing_features, unknown_features = vectorize_features(payload_or_features, FEATURE_SCHEMA)
    PROCESS_METRICS["missing_feature_total"] += len(missing_features)
    PROCESS_METRICS["unknown_feature_total"] += len(unknown_features)
    if unknown_features:
        _json_log("unknown_features_ignored", request_id=request_id, unknown_features=unknown_features[:20])

    frame = pd.DataFrame([ordered_dict], columns=FEATURES)
    try:
        supervised_meta = SUPERVISED_MODELS.predict_supervised(frame)
    except Exception as exc:
        PROCESS_METRICS["scoring_errors"] += 1
        _json_log("supervised_scoring_error", request_id=request_id, error=str(exc))
        raise RuntimeError(str(exc))

    model_used = supervised_meta["model_used"]
    if model_used == "catboost":
        PROCESS_METRICS["catboost_requests"] += 1
    else:
        PROCESS_METRICS["rf_requests"] += 1
    if supervised_meta.get("fallback_used"):
        PROCESS_METRICS["fallback_events"] += 1

    primary_raw = float(supervised_meta["score"])
    primary_cal = float(CALIBRATION_REGISTRY.calibrate(model_used, primary_raw))
    rf_raw = float(SUPERVISED_MODELS._predict_with("rf", frame)) if SUPERVISED_MODELS.rf_loaded else None
    rf_cal = CALIBRATION_REGISTRY.calibrate("rf", rf_raw) if rf_raw is not None else None
    cb_raw = float(SUPERVISED_MODELS._predict_with("catboost", frame)) if SUPERVISED_MODELS.catboost_ready else None
    cb_cal = CALIBRATION_REGISTRY.calibrate("catboost", cb_raw) if cb_raw is not None else None

    anomaly_score = _predict_anomaly(frame)
    rules = rules_score(ordered_dict)
    suspicious_triggers = _suspicious_trigger_count(ordered_dict)
    employee_id, peer_key = _entity_keys(payload_or_features)
    baseline_dev, baseline_detail = BASELINE_TRACKER.update_and_score(
        employee_id=employee_id,
        peer_key=peer_key,
        features=ordered_dict,
        tracked_features=BASELINE_FEATURES,
    )
    if suspicious_triggers == 0 and baseline_dev <= 0.2:
        anomaly_score = min(anomaly_score, 0.15)

    combined = combine_scores(
        supervised=primary_cal,
        anomaly=anomaly_score,
        baseline_dev=baseline_dev,
        rules=rules,
        weights=WEIGHTS,
        no_suspicious_cap=LOW_RISK_CAP,
    )
    final_score = combined["final_score"]

    missing_ratio = len(missing_features) / max(1, len(FEATURES))
    history_points = len(EMPLOYEE_SCORE_HISTORY[employee_id])
    confidence, confidence_reasons = _compute_confidence(
        missing_ratio=missing_ratio,
        unknown_count=len(unknown_features),
        history_points=history_points,
        anomaly_available=ANOMALY_MODEL is not None,
    )
    warnings = list(supervised_meta.get("warnings", []))
    if len(unknown_features) > 0 and "unknown_features_present" not in warnings:
        warnings.append("unknown_features_present")

    if missing_ratio >= MAX_MISSING_FEATURE_RATIO:
        final_score = min(final_score, MISSING_FEATURE_SCORE_CEILING)
        confidence = min(confidence, 0.45)
        warnings.append("high_missing_feature_ratio_ceiling_applied")

    if suspicious_triggers == 0 and baseline_dev <= 0.2:
        final_score = min(final_score, LOW_RISK_CAP)
        if anomaly_score > 0.1 and "anomaly_dampened_low_context" not in warnings:
            warnings.append("anomaly_dampened_low_context")

    smoothed_score, smoothing_applied = _stabilize_score(employee_id, final_score)
    top_risk_factors = _top_risk_factors(ordered_dict, model_used=model_used)
    shadows = _shadow_scores(frame)
    shadow_gap = None
    if shadows.get("rf") is not None and shadows.get("catboost") is not None:
        shadow_gap = round(abs(float(shadows["rf"]) - float(shadows["catboost"])), 4)

    PROCESS_METRICS["score_histogram"][_bin(smoothed_score)] += 1
    _update_feature_stats(ordered_dict)

    _json_log(
        "score_computed",
        request_id=request_id,
        employee_id=employee_id,
        score_version=SCORE_VERSION,
        model_used=model_used,
        fallback_used=supervised_meta.get("fallback_used", False),
        primary_available=supervised_meta.get("primary_available"),
        rf_available=supervised_meta.get("rf_available"),
        missing_features_count=len(missing_features),
        raw_vs_calibrated_difference=round(abs(primary_raw - primary_cal), 4),
        shadow_score_gap=shadow_gap,
        smoothing_applied=smoothing_applied,
        components=combined["components"],
        score=round(smoothed_score, 4),
        confidence_reasons=confidence_reasons,
    )

    return {
        "its_score": round(max(0.0, min(1.0, smoothed_score)), 4),
        "smoothed_score": round(max(0.0, min(1.0, smoothed_score)), 4),
        "risk_level": _risk_level(smoothed_score),
        "risk_band": risk_band(smoothed_score),
        "risk_class": 1 if smoothed_score >= 0.5 else 0,
        "confidence": round(max(0.0, min(1.0, confidence)), 3),
        "confidence_reasons": confidence_reasons,
        "top_risk_factors": top_risk_factors,
        "risk_factors": top_risk_factors,
        "components": combined["components"],
        "baseline_detail": baseline_detail,
        "missing_features": missing_features,
        "unknown_features_count": len(unknown_features),
        "model_used": model_used,
        "model_version": supervised_meta.get("model_version", MODEL_VERSION),
        "fallback_used": supervised_meta.get("fallback_used", False),
        "warnings": warnings,
        "suspicious_triggers": suspicious_triggers,
        "score_version": SCORE_VERSION,
        "shadow_scores": shadows,
        "rf_raw_score": round(rf_raw, 4) if rf_raw is not None else None,
        "rf_calibrated_score": round(rf_cal, 4) if rf_cal is not None else None,
        "catboost_raw_score": round(cb_raw, 4) if cb_raw is not None else None,
        "catboost_calibrated_score": round(cb_cal, 4) if cb_cal is not None else None,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
    }


def _single_payload_response(prediction):
    return {
        "itsScore": prediction["its_score"],
        "its_score": prediction["its_score"],
        "riskLevel": prediction["risk_level"],
        "risk_band": prediction["risk_band"],
        "confidence": prediction["confidence"],
        "confidence_reasons": prediction["confidence_reasons"],
        "risk_factors": prediction["risk_factors"],
        "riskFactors": prediction["top_risk_factors"],
        "modelVersion": MODEL_VERSION,
        "model_used": prediction["model_used"],
        "model_version": prediction["model_version"],
        "fallback_used": prediction["fallback_used"],
        "score_version": prediction["score_version"],
        "shadow_scores": prediction["shadow_scores"],
        "smoothed_score": prediction["smoothed_score"],
        "warnings": prediction["warnings"],
        "rf_raw_score": prediction["rf_raw_score"],
        "rf_calibrated_score": prediction["rf_calibrated_score"],
        "catboost_raw_score": prediction["catboost_raw_score"],
        "catboost_calibrated_score": prediction["catboost_calibrated_score"],
        "feature_schema_version": prediction["feature_schema_version"],
        "missing_features": prediction["missing_features"],
        "unknown_features_count": prediction["unknown_features_count"],
        "components": prediction["components"],
    }


def kafka_worker():
    try:
        consumer = KafkaConsumer(
            KAFKA_REQUEST_TOPIC,
            bootstrap_servers=KAFKA_BROKERS,
            group_id=KAFKA_GROUP_ID,
            value_deserializer=lambda m: m.decode("utf-8"),
            auto_offset_reset="latest",
            enable_auto_commit=True,
        )
        producer = KafkaProducer(
            bootstrap_servers=KAFKA_BROKERS,
            value_serializer=lambda v: v.encode("utf-8"),
        )
        _json_log("kafka_consumer_started", brokers=KAFKA_BROKERS)

        for message in consumer:
            PROCESS_METRICS["requests_total"] += 1
            try:
                started_at = time.perf_counter()
                data = json.loads(message.value)
                correlation_id = data.get("correlationId")
                event_id = (
                    data.get("eventId")
                    or data.get("event_id")
                    or correlation_id
                    or f"kafka-{int(time.time() * 1000)}"
                )
                reply_to = data.get("replyTo") or KAFKA_RESPONSE_TOPIC
                body = data.get("payload", {})
                response = {"correlationId": correlation_id, "payload": {}}

                if "records" in body:
                    batch_id = body.get("batchId", "unknown")
                    records = body.get("records", [])
                    predictions = []
                    models_used = []
                    fallback_any = False
                    skipped_missing_employee = 0
                    for record in records:
                        record_features = dict(record.get("features", {}) or {})
                        for key in ("employeeId", "employee_id", "userId", "department", "dept", "role"):
                            if record.get(key) is not None and record_features.get(key) is None:
                                record_features[key] = record.get(key)

                        employee_hint = (
                            record_features.get("employeeId")
                            or record_features.get("employee_id")
                            or record_features.get("userId")
                        )
                        if not employee_hint:
                            skipped_missing_employee += 1
                            continue

                        pred = predict_single(record_features)
                        models_used.append(pred["model_used"])
                        fallback_any = fallback_any or bool(pred["fallback_used"])
                        predictions.append(
                            {
                                "recordId": record.get("recordId"),
                                "predicted_its_score": pred["its_score"],
                                "its_score": pred["its_score"],
                                "risk_class": pred["risk_class"],
                                "model_used": pred["model_used"],
                                "fallback_used": pred["fallback_used"],
                                "score_version": pred["score_version"],
                                "rf_raw_score": pred["rf_raw_score"],
                                "rf_calibrated_score": pred["rf_calibrated_score"],
                                "catboost_raw_score": pred["catboost_raw_score"],
                                "catboost_calibrated_score": pred["catboost_calibrated_score"],
                                "feature_schema_version": pred["feature_schema_version"],
                                "missing_features": pred["missing_features"],
                                "unknown_features_count": pred["unknown_features_count"],
                                "top_risk_factors": pred["top_risk_factors"],
                                "risk_factors": pred["risk_factors"],
                                "components": pred["components"],
                            }
                        )
                    if skipped_missing_employee > 0:
                        _json_log(
                            "kafka_event_skipped_missing_employee_id",
                            event_id=event_id,
                            skipped=skipped_missing_employee,
                        )
                    response["payload"] = {
                        "batchId": batch_id,
                        "predictions": predictions,
                        "modelVersion": MODEL_VERSION,
                        "message": f"Processed {len(predictions)} records",
                    }
                    elapsed_ms = round((time.perf_counter() - started_at) * 1000, 2)
                    if not models_used:
                        model_used = "none"
                    elif len(set(models_used)) == 1:
                        model_used = models_used[0]
                    else:
                        model_used = "mixed"
                    _json_log(
                        "kafka_event_scored",
                        event_id=event_id,
                        model_used=model_used,
                        inference_time_ms=elapsed_ms,
                        fallback_used=fallback_any,
                        records=len(predictions),
                    )
                else:
                    pred = predict_single(body)
                    response["payload"] = _single_payload_response(pred)
                    elapsed_ms = round((time.perf_counter() - started_at) * 1000, 2)
                    _json_log(
                        "kafka_event_scored",
                        event_id=event_id,
                        model_used=pred["model_used"],
                        inference_time_ms=elapsed_ms,
                        fallback_used=pred["fallback_used"],
                        records=1,
                    )

                producer.send(reply_to, value=json.dumps(response))
                producer.flush()
            except RuntimeError as exc:
                PROCESS_METRICS["scoring_errors"] += 1
                _json_log(
                    "kafka_event_scored_error",
                    event_id=locals().get("event_id"),
                    model_used="none",
                    inference_time_ms=round((time.perf_counter() - locals().get("started_at", time.perf_counter())) * 1000, 2),
                    fallback_used=False,
                    error=str(exc),
                )
                producer.send(
                    reply_to,
                    value=json.dumps({"correlationId": correlation_id, "payload": {"error": str(exc), "status": 503}}),
                )
                producer.flush()
            except Exception as exc:
                PROCESS_METRICS["scoring_errors"] += 1
                _json_log(
                    "kafka_event_scored_error",
                    event_id=locals().get("event_id"),
                    model_used="unknown",
                    inference_time_ms=round((time.perf_counter() - locals().get("started_at", time.perf_counter())) * 1000, 2),
                    fallback_used=False,
                    error=str(exc),
                )
                _json_log("kafka_processing_error", error=str(exc))
    except Exception as exc:
        _json_log("kafka_worker_failed", error=str(exc))


@app.route("/health", methods=["GET"])
def health_check():
    health = SUPERVISED_MODELS.health_snapshot()
    status = "degraded" if health.get("degraded") else "healthy"
    return jsonify(
        {
            "status": status,
            "service": "AdminView ML Model",
            "version": MODEL_VERSION,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "score_version": SCORE_VERSION,
            "primary_model": health.get("primary_model"),
            "fallback_model": health.get("fallback_model"),
            "catboost_loaded": health.get("catboost_loaded"),
            "catboost_ready": health.get("catboost_ready"),
            "rf_loaded": health.get("rf_loaded"),
            "enforce_primary": health.get("enforce_primary"),
            "allow_fallback": health.get("allow_fallback"),
            "degraded": health.get("degraded"),
            "timestamp": datetime.utcnow().isoformat() + "Z",
        }
    )


@app.route("/metrics", methods=["GET"])
def metrics():
    return jsonify(
        {
            "requests_total": PROCESS_METRICS["requests_total"],
            "records_total": PROCESS_METRICS["records_total"],
            "catboost_requests": PROCESS_METRICS["catboost_requests"],
            "rf_requests": PROCESS_METRICS["rf_requests"],
            "fallback_events": PROCESS_METRICS["fallback_events"],
            "scoring_errors": PROCESS_METRICS["scoring_errors"],
            "missing_feature_total": PROCESS_METRICS["missing_feature_total"],
            "unknown_feature_total": PROCESS_METRICS["unknown_feature_total"],
            "missing_feature_rate": round(
                PROCESS_METRICS["missing_feature_total"] / max(1, PROCESS_METRICS["records_total"] * len(FEATURES)), 6
            ),
            "score_histogram": dict(PROCESS_METRICS["score_histogram"]),
            "last_drift_log_at": LAST_DRIFT_LOG_AT,
        }
    )


@app.route("/predict", methods=["POST"])
def predict():
    PROCESS_METRICS["requests_total"] += 1
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400

    batch_id = data.get("batchId", "unknown")
    records = data.get("records", [])
    if not records:
        return jsonify({"error": "No records provided"}), 400

    predictions = []
    for record in records:
        try:
            pred = predict_single(record.get("features", {}))
        except RuntimeError as exc:
            return jsonify({"error": str(exc)}), 503
        predictions.append(
            {
                "recordId": record.get("recordId"),
                "predicted_its_score": pred["its_score"],
                "risk_class": pred["risk_class"],
                "model_used": pred["model_used"],
                "fallback_used": pred["fallback_used"],
                "score_version": pred["score_version"],
                "rf_raw_score": pred["rf_raw_score"],
                "rf_calibrated_score": pred["rf_calibrated_score"],
                "catboost_raw_score": pred["catboost_raw_score"],
                "catboost_calibrated_score": pred["catboost_calibrated_score"],
                "feature_schema_version": pred["feature_schema_version"],
                "missing_features": pred["missing_features"],
                "unknown_features_count": pred["unknown_features_count"],
                "top_risk_factors": pred["top_risk_factors"],
                "risk_factors": pred["risk_factors"],
                "components": pred["components"],
            }
        )

    return jsonify(
        {
            "batchId": batch_id,
            "predictions": predictions,
            "modelVersion": MODEL_VERSION,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "message": f"Processed {len(records)} records",
        }
    )


@app.route("/predict/single", methods=["POST"])
def predict_single_endpoint():
    PROCESS_METRICS["requests_total"] += 1
    payload = request.get_json() or {}
    try:
        pred = predict_single(payload)
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 503
    return jsonify(_single_payload_response(pred))


@app.route("/model/info", methods=["GET"])
def model_info():
    return jsonify(
        {
            "modelVersion": MODEL_VERSION,
            "score_version": SCORE_VERSION,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "calibrator_versions": CALIBRATION_REGISTRY.versions(),
            "model_policy": MODEL_POLICY.as_dict(),
            "description": "CatBoost/RF supervised scoring + calibration + baseline/anomaly ensemble",
            "features": FEATURES,
            "weights": WEIGHTS,
        }
    )


if __name__ == "__main__":
    kafka_thread = threading.Thread(target=kafka_worker, daemon=True)
    kafka_thread.start()
    print("Starting AdminView ML Model Server...")
    print(f"Model Version: {MODEL_VERSION}")
    print("Health Check: http://localhost:8000/health")
    print("Metrics: http://localhost:8000/metrics")
    print("Prediction Endpoint: http://localhost:8000/predict")
    print("Single Prediction Endpoint: http://localhost:8000/predict/single")
    print("Model Info: http://localhost:8000/model/info")

    debug_mode = os.getenv("ML_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=8000, debug=debug_mode, use_reloader=False)
