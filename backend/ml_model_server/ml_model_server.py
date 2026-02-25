from collections import defaultdict
from datetime import datetime
import json
import logging
import os
import threading

from flask import Flask, jsonify, request
from kafka import KafkaConsumer, KafkaProducer
import pandas as pd

from baseline import BaselineTracker
from calibration import get_calibrator
from feature_pipeline import load_feature_schema, vectorize_features
from model_registry import ModelSelectionPolicy, SupervisedModelManager, load_anomaly_model, write_manifest
from scoring import combine_scores, load_scoring_weights, rules_score


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logging.getLogger("kafka").setLevel(logging.WARNING)
logging.getLogger("werkzeug").setLevel(logging.WARNING)

app = Flask(__name__)

FEATURE_SCHEMA = load_feature_schema()
FEATURES = FEATURE_SCHEMA["ordered_features"]
FEATURE_SCHEMA_VERSION = FEATURE_SCHEMA["feature_schema_version"]
MODEL_VERSION = os.getenv("ML_MODEL_VERSION", "rf_v2")
CALIBRATOR = get_calibrator()
WEIGHTS = load_scoring_weights()
MODEL_POLICY = ModelSelectionPolicy()
SUPERVISED_MODELS = SupervisedModelManager(
    feature_schema_version=FEATURE_SCHEMA_VERSION,
    feature_names=FEATURES,
    policy=MODEL_POLICY,
)
ANOMALY_MODEL = load_anomaly_model()
BASELINE_TRACKER = BaselineTracker(
    max_points=int(os.getenv("ML_BASELINE_MAX_POINTS", "5000")),
    windows_days=(
        int(os.getenv("ML_BASELINE_WINDOW_1_DAYS", "7")),
        int(os.getenv("ML_BASELINE_WINDOW_2_DAYS", "14")),
        int(os.getenv("ML_BASELINE_WINDOW_3_DAYS", "30")),
    ),
)

KAFKA_BROKERS = os.getenv("KAFKA_BROKERS", "localhost:9092")
KAFKA_REQUEST_TOPIC = os.getenv("KAFKA_REQUEST_TOPIC", "ml-its-requests")
KAFKA_RESPONSE_TOPIC = os.getenv("KAFKA_RESPONSE_TOPIC", "ml-its-responses")
KAFKA_GROUP_ID = os.getenv("KAFKA_CONSUMER_GROUP_ID", "adminview-ml-consumer")

PROCESS_METRICS = {
    "requests_total": 0,
    "records_total": 0,
    "fallback_to_rf_total": 0,
    "missing_feature_total": 0,
    "unknown_feature_total": 0,
    "score_histogram": defaultdict(int),
    "catboost_requests": 0,
    "rf_requests": 0,
    "fallback_events": 0,
    "scoring_errors": 0,
}
FEATURE_STATS = defaultdict(lambda: {"count": 0, "sum": 0.0, "min": None, "max": None})
LAST_DRIFT_LOG_AT = None
DRIFT_LOG_EVERY = int(os.getenv("ML_DRIFT_LOG_EVERY", "100"))

BASELINE_FEATURES = (
    "typing_speed",
    "mouse_speed",
    "file_access_frequency",
    "copy_paste_count",
    "session_duration",
    "anomaly_score",
    "suspicious_devices",
)

write_manifest(
    model_version=MODEL_VERSION,
    feature_schema_version=FEATURE_SCHEMA_VERSION,
    extra={
        "supervised_model_active": SUPERVISED_MODELS.health_snapshot().get("primary_model"),
        "calibrator_version": CALIBRATOR.version,
        "weights": WEIGHTS,
        "model_policy": MODEL_POLICY.as_dict(),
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
    payload = {"ts": datetime.utcnow().isoformat() + "Z", "event": event, **kwargs}
    logger.info(json.dumps(payload))


def _bin(score: float):
    if score < 0.3:
        return "0.0-0.3"
    if score < 0.7:
        return "0.3-0.7"
    return "0.7-1.0"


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


def _predict_supervised(frame: pd.DataFrame):
    result = SUPERVISED_MODELS.predict_supervised(frame)
    proba = float(result["score"])
    calibrated = float(CALIBRATOR.calibrate(proba))
    model_used = result["model_used"]
    if model_used == "catboost":
        PROCESS_METRICS["catboost_requests"] += 1
    if model_used == "rf":
        PROCESS_METRICS["rf_requests"] += 1
    if result.get("fallback_used"):
        PROCESS_METRICS["fallback_to_rf_total"] += 1
        PROCESS_METRICS["fallback_events"] += 1
    return proba, calibrated, result


def _predict_anomaly(frame: pd.DataFrame):
    if ANOMALY_MODEL is None:
        return 0.0
    try:
        raw = float(ANOMALY_MODEL.decision_function(frame)[0])
        # Lower decision_function => more anomalous. Convert to [0,1].
        anomaly_score = 1.0 / (1.0 + pow(2.718281828, raw * 4.0))
        return max(0.0, min(1.0, anomaly_score))
    except Exception:
        return 0.0


def _top_risk_factors(ordered_dict, model_used, top_n=4):
    importances = SUPERVISED_MODELS.feature_importances(model_used=model_used)
    if importances is None:
        return []
    try:
        if hasattr(importances, "tolist"):
            importances = importances.tolist()
    except Exception:
        pass
    if not isinstance(importances, (list, tuple)):
        return []
    if len(importances) < len(FEATURES):
        return []
    factors = []
    for idx, feature in enumerate(FEATURES):
        feature_meta = FEATURE_SCHEMA["features"].get(feature, {})
        max_val = float(feature_meta.get("max", 1.0) or 1.0)
        normalized_value = min(1.0, abs(float(ordered_dict.get(feature, 0.0))) / max(1.0, max_val))
        contribution = float(importances[idx]) * normalized_value
        if contribution <= 0:
            continue
        factors.append(
            {
                "feature": feature,
                "group": feature_meta.get("group", "unknown"),
                "contribution": round(contribution, 4),
            }
        )
    factors.sort(key=lambda item: item["contribution"], reverse=True)
    return factors[:top_n]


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


def predict_single(payload_or_features):
    PROCESS_METRICS["records_total"] += 1
    ordered_dict, missing_features, unknown_features = vectorize_features(payload_or_features, FEATURE_SCHEMA)

    PROCESS_METRICS["missing_feature_total"] += len(missing_features)
    PROCESS_METRICS["unknown_feature_total"] += len(unknown_features)
    if unknown_features:
        _json_log("unknown_features_ignored", unknown_features=unknown_features[:30])

    frame = pd.DataFrame([ordered_dict], columns=FEATURES)
    request_id = payload_or_features.get("requestId") or payload_or_features.get("correlationId") or f"req-{datetime.utcnow().timestamp()}"
    try:
        raw_score, supervised_score, supervised_meta = _predict_supervised(frame)
    except Exception as exc:
        PROCESS_METRICS["scoring_errors"] += 1
        _json_log("supervised_scoring_error", request_id=request_id, error=str(exc))
        raise
    anomaly_score = _predict_anomaly(frame)
    rules = rules_score(ordered_dict)

    employee_id, peer_key = _entity_keys(payload_or_features)
    baseline_dev, baseline_detail = BASELINE_TRACKER.update_and_score(
        employee_id=employee_id,
        peer_key=peer_key,
        features=ordered_dict,
        tracked_features=BASELINE_FEATURES,
    )

    combined = combine_scores(
        supervised=supervised_score,
        anomaly=anomaly_score,
        baseline_dev=baseline_dev,
        rules=rules,
        weights=WEIGHTS,
        no_suspicious_cap=float(os.getenv("ML_LOW_RISK_CAP", "0.3")),
    )
    final_score = combined["final_score"]
    PROCESS_METRICS["score_histogram"][_bin(final_score)] += 1
    _update_feature_stats(ordered_dict)

    model_used = supervised_meta.get("model_used", "rf")
    top_risk_factors = _top_risk_factors(ordered_dict, model_used=model_used)
    coverage = 1.0 - (len(missing_features) / max(1, len(FEATURES)))
    confidence = max(0.2, min(0.99, (0.65 * coverage) + (0.35 * (1.0 - baseline_dev))))

    _json_log(
        "score_computed",
        request_id=request_id,
        employee_id=employee_id,
        model_used=model_used,
        fallback_used=supervised_meta.get("fallback_used", False),
        primary_available=supervised_meta.get("primary_available"),
        rf_available=supervised_meta.get("rf_available"),
        rf_raw_score=round(raw_score, 4),
        rf_calibrated_score=round(supervised_score, 4),
        final_score=round(final_score, 4),
        components=combined["components"],
        missing_features_count=len(missing_features),
        warnings=supervised_meta.get("warnings", []),
    )

    return {
        "raw_score": round(raw_score, 4),
        "calibrated_score": round(supervised_score, 4),
        "its_score": round(final_score, 4),
        "risk_level": _risk_level(final_score),
        "risk_class": 1 if final_score >= 0.5 else 0,
        "top_risk_factors": top_risk_factors,
        "ordered_features": ordered_dict,
        "missing_features": missing_features,
        "unknown_features": unknown_features,
        "confidence": round(confidence, 3),
        "supervised_model": model_used,
        "model_used": model_used,
        "model_version": supervised_meta.get("model_version", MODEL_VERSION),
        "fallback_used": supervised_meta.get("fallback_used", False),
        "warnings": supervised_meta.get("warnings", []),
        "components": combined["components"],
        "baseline_detail": baseline_detail,
    }


def _single_payload_response(prediction):
    return {
        "itsScore": prediction["its_score"],
        "riskLevel": prediction["risk_level"],
        "confidence": prediction["confidence"],
        "riskFactors": prediction["top_risk_factors"],
        "modelVersion": MODEL_VERSION,
        "model_used": prediction["model_used"],
        "model_version": prediction["model_version"],
        "supervised_model": prediction["supervised_model"],
        "fallback_used": prediction["fallback_used"],
        "warnings": prediction["warnings"],
        "rf_raw_score": prediction["raw_score"],
        "rf_calibrated_score": prediction["calibrated_score"],
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "missing_features": prediction["missing_features"],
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
            try:
                PROCESS_METRICS["requests_total"] += 1
                data = json.loads(message.value)
                correlation_id = data.get("correlationId")
                reply_to = data.get("replyTo") or KAFKA_RESPONSE_TOPIC
                body = data.get("payload", {})
                response = {"correlationId": correlation_id, "payload": {}}

                if "records" in body:
                    batch_id = body.get("batchId", "unknown")
                    records = body.get("records", [])
                    predictions = []
                    for record in records:
                        prediction = predict_single(record.get("features", {}))
                        predictions.append(
                            {
                                "recordId": record.get("recordId"),
                                "predicted_its_score": prediction["its_score"],
                                "risk_class": prediction["risk_class"],
                                "message": "Prediction from Admin View ML model",
                                "supervised_model": prediction["supervised_model"],
                                "rf_raw_score": prediction["raw_score"],
                                "rf_calibrated_score": prediction["calibrated_score"],
                                "feature_schema_version": FEATURE_SCHEMA_VERSION,
                                "missing_features": prediction["missing_features"],
                                "top_risk_factors": prediction["top_risk_factors"],
                                "components": prediction["components"],
                            }
                        )
                    response["payload"] = {
                        "batchId": batch_id,
                        "predictions": predictions,
                        "modelVersion": MODEL_VERSION,
                        "message": f"Processed {len(records)} records",
                    }
                else:
                    try:
                        prediction = predict_single(body)
                        response["payload"] = _single_payload_response(prediction)
                    except RuntimeError as exc:
                        response["payload"] = {"error": str(exc), "status": 503}

                producer.send(reply_to, value=json.dumps(response))
                producer.flush()
            except Exception as e:
                _json_log("kafka_processing_error", error=str(e))
    except Exception as e:
        _json_log("kafka_worker_failed", error=str(e))


@app.route("/health", methods=["GET"])
def health_check():
    health = SUPERVISED_MODELS.health_snapshot()
    status = "healthy" if not health.get("degraded") else "degraded"
    return jsonify(
        {
            "status": status,
            "service": "AdminView ML Model",
            "version": MODEL_VERSION,
            "supervised_model_active": health.get("primary_model"),
            "catboost_loaded": health.get("catboost_loaded"),
            "rf_loaded": health.get("rf_loaded"),
            "primary_model": health.get("primary_model"),
            "fallback_model": health.get("fallback_model"),
            "enforce_primary": health.get("enforce_primary"),
            "allow_fallback": health.get("allow_fallback"),
            "degraded": health.get("degraded"),
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "timestamp": datetime.utcnow().isoformat() + "Z",
        }
    )


@app.route("/metrics", methods=["GET"])
def metrics():
    snapshot = {
        "requests_total": PROCESS_METRICS["requests_total"],
        "records_total": PROCESS_METRICS["records_total"],
        "fallback_to_rf_total": PROCESS_METRICS["fallback_to_rf_total"],
        "missing_feature_total": PROCESS_METRICS["missing_feature_total"],
        "unknown_feature_total": PROCESS_METRICS["unknown_feature_total"],
        "missing_feature_rate": round(
            PROCESS_METRICS["missing_feature_total"] / max(1, PROCESS_METRICS["records_total"] * len(FEATURES)), 6
        ),
        "score_histogram": dict(PROCESS_METRICS["score_histogram"]),
        "last_drift_log_at": LAST_DRIFT_LOG_AT,
        "catboost_requests": PROCESS_METRICS["catboost_requests"],
        "rf_requests": PROCESS_METRICS["rf_requests"],
        "fallback_events": PROCESS_METRICS["fallback_events"],
        "scoring_errors": PROCESS_METRICS["scoring_errors"],
    }
    return jsonify(snapshot)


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
            prediction = predict_single(record.get("features", {}))
        except RuntimeError as exc:
            return jsonify({"error": str(exc)}), 503
        predictions.append(
            {
                "recordId": record.get("recordId"),
                "predicted_its_score": prediction["its_score"],
                "risk_class": prediction["risk_class"],
                "message": "Prediction from Admin View ML model",
                "supervised_model": prediction["supervised_model"],
                "model_used": prediction["model_used"],
                "model_version": prediction["model_version"],
                "fallback_used": prediction["fallback_used"],
                "warnings": prediction["warnings"],
                "rf_raw_score": prediction["raw_score"],
                "rf_calibrated_score": prediction["calibrated_score"],
                "feature_schema_version": FEATURE_SCHEMA_VERSION,
                "missing_features": prediction["missing_features"],
                "top_risk_factors": prediction["top_risk_factors"],
                "components": prediction["components"],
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
        prediction = predict_single(payload)
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 503
    return jsonify(_single_payload_response(prediction))


@app.route("/model/info", methods=["GET"])
def model_info():
    return jsonify(
        {
            "modelVersion": MODEL_VERSION,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "calibrator_version": CALIBRATOR.version,
            "supervised_model_active": SUPERVISED_MODELS.health_snapshot().get("primary_model"),
            "model_policy": MODEL_POLICY.as_dict(),
            "description": "CatBoost/RF insider threat model with calibrated ensemble scoring",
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
