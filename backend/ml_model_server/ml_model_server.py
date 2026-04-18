from __future__ import annotations

import json
import logging
import os
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

import joblib
import pandas as pd
from flask import Flask, jsonify, request
from kafka import KafkaConsumer, KafkaProducer
from kafka.errors import KafkaError, NoBrokersAvailable

from collusion_detector import register_collusion_routes
from dna_bp import dna_bp
from feature_pipeline import load_feature_schema, vectorize_features
from forecast_bp import forecast_bp
from isolation_forest_bp import isolation_forest_bp
from isolation_forest_model import score_session as score_zero_day_session
from behavioral_dna import match_dna


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logging.getLogger("kafka").setLevel(logging.WARNING)
logging.getLogger("werkzeug").setLevel(logging.WARNING)

BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
FEATURE_NAMES_PATH = ARTIFACTS_DIR / "feature_names.json"
MODEL_CONFIG_PATH = ARTIFACTS_DIR / "model_config.json"
LEGACY_MODEL_PATH = BASE_DIR / "insider_threat_rf_model.pkl"

KAFKA_BROKERS = os.getenv("KAFKA_BROKERS", "localhost:9092")
KAFKA_REQUEST_TOPIC = os.getenv("KAFKA_REQUEST_TOPIC", "ml-its-requests")
KAFKA_RESPONSE_TOPIC = os.getenv("KAFKA_RESPONSE_TOPIC", "ml-its-responses")
KAFKA_GROUP_ID = os.getenv("KAFKA_CONSUMER_GROUP_ID", "adminview-ml-consumer")
BEHAVIORAL_EVENTS_TOPIC = os.getenv("KAFKA_BEHAVIORAL_TOPIC", "behavioral.events")
ITS_SCORES_TOPIC = os.getenv("KAFKA_ITS_SCORES_TOPIC", "its.scores")

app = Flask(__name__)
register_collusion_routes(app)
app.register_blueprint(isolation_forest_bp)
app.register_blueprint(dna_bp)
app.register_blueprint(forecast_bp)
FEATURE_SCHEMA = load_feature_schema()
FEATURES = FEATURE_SCHEMA["ordered_features"]

PROCESS_METRICS: Dict[str, Any] = {
    "requests_total": 0,
    "records_total": 0,
    "errors_total": 0,
    "last_request_at": None,
    "model_path": "",
}


class _CompatibilityPolicy:
    def __init__(self) -> None:
        self.primary_model = "rf"
        self.fallback_model = "rf"
        self.enforce_primary = False
        self.allow_fallback = True


class _CompatibilityManager:
    def __init__(self) -> None:
        self.policy = _CompatibilityPolicy()
        self.catboost_ready = False
        self.catboost_loaded = False
        self.rf_loaded = True


SUPERVISED_MODELS = _CompatibilityManager()


def _load_model_bundle() -> tuple[Any, Any, List[str]]:
    feature_names = FEATURES
    if FEATURE_NAMES_PATH.exists():
        feature_names = json.loads(FEATURE_NAMES_PATH.read_text(encoding="utf-8"))
    if len(feature_names) != 20:
        raise RuntimeError(
            f"Feature contract invalid: expected 20 ordered features, found {len(feature_names)}"
        )

    model_path = MODEL_PATH if MODEL_PATH.exists() else LEGACY_MODEL_PATH
    scaler_path = SCALER_PATH
    model = joblib.load(model_path)
    scaler = joblib.load(scaler_path) if scaler_path.exists() else None
    PROCESS_METRICS["model_path"] = str(model_path)
    return model, scaler, feature_names


MODEL, SCALER, LOADED_FEATURES = _load_model_bundle()
MODEL_CONFIG = json.loads(MODEL_CONFIG_PATH.read_text(encoding="utf-8")) if MODEL_CONFIG_PATH.exists() else {}
MODEL_THRESHOLD = float(MODEL_CONFIG.get("breach_threshold", MODEL_CONFIG.get("threshold", 0.70)))
MODEL_PROBABILITY_POWER = float(MODEL_CONFIG.get("probability_power", 1.0))
print(f"[ML] Loaded model: {PROCESS_METRICS['model_path']}")
print(f"[ML] Feature count: {len(LOADED_FEATURES)}")


def _risk_level(score: float) -> str:
    if score >= 0.85:
        return "critical"
    if score >= MODEL_THRESHOLD:
        return "high"
    if score >= 0.30:
        return "medium"
    return "low"


def _to_frame(payload_or_features: Dict[str, Any]) -> tuple[pd.DataFrame, List[str], List[str], Dict[str, float]]:
    ordered_dict, missing_features, unknown_features = vectorize_features(
        payload_or_features, FEATURE_SCHEMA
    )
    frame = pd.DataFrame([[ordered_dict[name] for name in LOADED_FEATURES]], columns=LOADED_FEATURES)
    if SCALER is not None:
        frame = pd.DataFrame(
            SCALER.transform(frame),
            columns=LOADED_FEATURES,
        )
    return frame, missing_features, unknown_features, ordered_dict


def predict_single(payload_or_features: Dict[str, Any]) -> Dict[str, Any]:
    if (
        SUPERVISED_MODELS.policy.primary_model == "catboost"
        and SUPERVISED_MODELS.policy.enforce_primary
        and not SUPERVISED_MODELS.policy.allow_fallback
        and not SUPERVISED_MODELS.catboost_ready
    ):
        raise RuntimeError("primary_model_unavailable")
    PROCESS_METRICS["records_total"] += 1
    PROCESS_METRICS["last_request_at"] = datetime.utcnow().isoformat() + "Z"
    frame, missing_features, unknown_features, ordered_dict = _to_frame(payload_or_features)
    raw_score = float(MODEL.predict_proba(frame)[0][1])
    its_score = float(raw_score ** MODEL_PROBABILITY_POWER)
    risk_level = _risk_level(its_score)
    return {
        "its_score": round(its_score, 4),
        "itsScore": round(its_score, 4),
        "risk_level": risk_level,
        "riskLevel": risk_level,
        "risk_band": "breach" if its_score >= MODEL_THRESHOLD else "normal",
        "risk_class": 1 if its_score >= MODEL_THRESHOLD else 0,
        "breach": bool(its_score >= MODEL_THRESHOLD),
        "prediction": 1 if its_score >= MODEL_THRESHOLD else 0,
        "threshold_used": MODEL_THRESHOLD,
        "confidence": round(max(0.5, abs(its_score - 0.5) * 2.0), 4),
        "feature_schema_version": FEATURE_SCHEMA["feature_schema_version"],
        "feature_names": LOADED_FEATURES,
        "feature_vector": [ordered_dict[name] for name in LOADED_FEATURES],
        "missing_features": missing_features,
        "unknown_features_count": len(unknown_features),
        "model_used": "random_forest_20f",
        "model_version": "random_forest_20f",
        "top_risk_factors": [],
        "risk_factors": [],
        "raw_probability": round(raw_score, 4),
    }


def _single_payload_response(prediction: Dict[str, Any]) -> Dict[str, Any]:
    return prediction


def compute_zero_day_boost(anomaly_score: float, is_anomaly: bool, model_ready: bool = True) -> float:
    if not model_ready:
        return 0.0
    if is_anomaly and anomaly_score >= 0.85:
        return 0.20
    if is_anomaly and anomaly_score >= 0.70:
        return 0.14
    if is_anomaly and anomaly_score >= 0.55:
        return 0.08
    if (not is_anomaly) and anomaly_score >= 0.75:
        return 0.04
    return 0.0


def compute_dna_boost(dna_result: Dict[str, Any]) -> float:
    if not dna_result.get("profileReady"):
        return 0.0
    similarity = float(dna_result.get("similarityScore", 1.0) or 1.0)
    is_match = bool(dna_result.get("isMatch", True))
    if (not is_match) and similarity < 0.40:
        return 0.45
    if (not is_match) and similarity < 0.55:
        return 0.32
    if (not is_match) and similarity < 0.72:
        return 0.18
    if is_match and similarity < 0.80:
        return 0.05
    return 0.0


def compute_browser_exfil_boost(browser_exfil_data: Dict[str, Any]) -> float:
    risk = str((browser_exfil_data or {}).get("exfilRisk", "CLEAR") or "CLEAR").upper()
    if risk == "HIGH":
        return 0.40
    if risk == "MEDIUM":
        return 0.25
    if risk == "LOW":
        return 0.10
    return 0.0


# ============================================================
# kafka-python valid consumer params (NOT confluent-kafka):
# ✅ bootstrap_servers, group_id, auto_offset_reset
# ✅ enable_auto_commit, auto_commit_interval_ms
# ✅ session_timeout_ms, heartbeat_interval_ms
# ✅ max_poll_interval_ms, max_poll_records
# ✅ consumer_timeout_ms (raises StopIteration when no messages)
# ✅ reconnect_backoff_ms, reconnect_backoff_max_ms
# ✅ api_version_auto_timeout_ms
# ✅ value_deserializer, key_deserializer
#
# ❌ socket_timeout_ms       — confluent-kafka only
# ❌ connections_max_idle_ms — confluent-kafka only
# ❌ request_timeout_ms      — producer only, NOT consumer
# ============================================================
def create_consumer_with_retry(
    topic: str,
    brokers: str | List[str],
    group_id: str,
    value_deserializer,
    max_attempts: int = 10,
) -> KafkaConsumer:
    broker_list = brokers if isinstance(brokers, list) else [brokers]
    for attempt in range(1, max_attempts + 1):
        try:
            consumer = KafkaConsumer(
                topic,
                bootstrap_servers=broker_list,
                value_deserializer=value_deserializer,
                auto_offset_reset="latest",
                enable_auto_commit=True,
                group_id=group_id,
                consumer_timeout_ms=1000,
                session_timeout_ms=30000,
                heartbeat_interval_ms=10000,
                max_poll_interval_ms=300000,
                reconnect_backoff_ms=500,
                reconnect_backoff_max_ms=10000,
                api_version_auto_timeout_ms=10000,
            )
            logger.info("[Kafka] Consumer connected to %s on attempt %s", topic, attempt)
            return consumer
        except NoBrokersAvailable:
            logger.warning(
                "[Kafka] Broker not available for %s, attempt %s/%s. Retrying in 5s...",
                topic,
                attempt,
                max_attempts,
            )
            time.sleep(5)
        except Exception as exc:
            logger.warning(
                "[Kafka] Consumer init failed for %s attempt %s/%s: %s. Retrying in 5s...",
                topic,
                attempt,
                max_attempts,
                exc,
            )
            time.sleep(5)
    raise RuntimeError(f"Could not connect to Kafka for topic {topic} after maximum attempts")


def create_producer_with_retry(brokers: str | List[str], max_attempts: int = 10) -> KafkaProducer:
    broker_list = brokers if isinstance(brokers, list) else [brokers]
    for attempt in range(1, max_attempts + 1):
        try:
            producer = KafkaProducer(
                bootstrap_servers=broker_list,
                value_serializer=lambda value: json.dumps(value).encode("utf-8"),
                acks="all",
                retries=5,
                retry_backoff_ms=500,
                reconnect_backoff_ms=500,
                reconnect_backoff_max_ms=10000,
                request_timeout_ms=30000,
            )
            logger.info("[Kafka] Producer connected on attempt %s", attempt)
            return producer
        except NoBrokersAvailable:
            logger.warning("[Kafka] Producer broker not available, attempt %s/%s. Retrying in 5s...", attempt, max_attempts)
            time.sleep(5)
        except Exception as exc:
            logger.warning("[Kafka] Producer init failed attempt %s/%s: %s. Retrying in 5s...", attempt, max_attempts, exc)
            time.sleep(5)
    raise RuntimeError("Could not create Kafka producer")


_json_producer: KafkaProducer | None = None
_producer_lock = threading.Lock()


def safe_produce(topic: str, value: Dict[str, Any]) -> bool:
    global _json_producer
    with _producer_lock:
        for attempt in range(3):
            try:
                if _json_producer is None:
                    _json_producer = create_producer_with_retry(KAFKA_BROKERS)
                future = _json_producer.send(topic, value)
                future.get(timeout=10)
                return True
            except Exception as exc:
                logger.error("[Kafka] Produce to %s failed attempt %s: %s", topic, attempt + 1, exc)
                try:
                    if _json_producer is not None:
                        _json_producer.close()
                except Exception:
                    pass
                _json_producer = None
                time.sleep(2)
    logger.error("[Kafka] Failed to produce to %s after 3 attempts", topic)
    return False


def run_consumer_loop(
    topic: str,
    group_id: str,
    value_deserializer,
    handler_fn,
    started_event: str,
) -> None:
    consumer: KafkaConsumer | None = None
    while True:
        try:
            if consumer is None:
                consumer = create_consumer_with_retry(
                    topic,
                    KAFKA_BROKERS,
                    group_id,
                    value_deserializer,
                )
                logger.info(
                    json.dumps(
                        {
                            "ts": datetime.utcnow().isoformat() + "Z",
                            "event": started_event,
                            "topic": topic,
                        }
                    )
                )

            while True:
                msg_pack = consumer.poll(timeout_ms=1000)
                for _, messages in msg_pack.items():
                    for message in messages:
                        try:
                            handler_fn(message.value)
                        except Exception as exc:
                            PROCESS_METRICS["errors_total"] += 1
                            logger.error("[Kafka] Handler error on %s: %s", topic, exc)
        except Exception as exc:
            logger.error("[Kafka] Consumer error on topic %s: %s. Reconnecting in 5s...", topic, exc)
            try:
                if consumer is not None:
                    consumer.close()
            except Exception:
                pass
            consumer = None
            time.sleep(5)


def _handle_rpc_message(raw_message: str) -> None:
    correlation_id = None
    reply_to = KAFKA_RESPONSE_TOPIC
    try:
        payload = json.loads(raw_message)
        correlation_id = payload.get("correlationId")
        reply_to = payload.get("replyTo") or KAFKA_RESPONSE_TOPIC
        body = payload.get("payload", {})
        response_payload: Dict[str, Any]

        if "records" in body:
            predictions = []
            for record in body.get("records", []):
                features_payload = record.get("features", {}) or {}
                for passthrough in ("employeeId", "employee_id", "sessionId", "timestamp"):
                    if record.get(passthrough) is not None and features_payload.get(passthrough) is None:
                        features_payload[passthrough] = record.get(passthrough)
                pred = predict_single(features_payload)
                predictions.append(
                    {
                        "recordId": record.get("recordId"),
                        "predicted_its_score": pred["its_score"],
                        "its_score": pred["its_score"],
                        "risk_class": pred["risk_class"],
                        "breach": pred["breach"],
                        "model_used": pred["model_used"],
                        "model_version": pred["model_version"],
                        "feature_schema_version": pred["feature_schema_version"],
                        "missing_features": pred["missing_features"],
                        "unknown_features_count": pred["unknown_features_count"],
                        "risk_factors": pred["risk_factors"],
                        "top_risk_factors": pred["top_risk_factors"],
                    }
                )
            response_payload = {
                "batchId": body.get("batchId", "unknown"),
                "predictions": predictions,
                "modelVersion": "random_forest_20f",
                "feature_schema_version": FEATURE_SCHEMA["feature_schema_version"],
                "message": f"Processed {len(predictions)} records",
            }
        else:
            response_payload = _single_payload_response(predict_single(body))

        safe_produce(
            reply_to,
            {
                "correlationId": correlation_id,
                "payload": response_payload,
            },
        )
    except Exception as exc:
        PROCESS_METRICS["errors_total"] += 1
        safe_produce(
            reply_to,
            {
                "correlationId": correlation_id,
                "payload": {"error": str(exc), "status": 503},
            },
        )


def kafka_worker() -> None:
    run_consumer_loop(
        KAFKA_REQUEST_TOPIC,
        KAFKA_GROUP_ID,
        lambda m: m.decode("utf-8"),
        _handle_rpc_message,
        "kafka_consumer_started",
    )


def _handle_behavioral_message(event: Dict[str, Any]) -> None:
    event = event or {}
    metrics = event.get("metrics") or {}
    prediction = predict_single(metrics)
    zero_day_result = score_zero_day_session(prediction.get("feature_vector") or metrics.get("features") or [])
    zero_day_boost = compute_zero_day_boost(
        float(zero_day_result.get("anomalyScore", 0.0) or 0.0),
        bool(zero_day_result.get("isAnomaly", False)),
        bool(zero_day_result.get("modelReady", False)),
    )
    dna_payload = event.get("keystrokeDNA") or event.get("keystroke_dna") or {}
    dna_result = match_dna(str(event.get("employeeId") or ""), dna_payload) if dna_payload else {
        "similarityScore": 1.0,
        "isMatch": True,
        "meanZScore": 0.0,
        "profileReady": False,
        "sessionCount": 0,
    }
    dna_boost = compute_dna_boost(dna_result)
    browser_exfil_data = event.get("browserExfilData") or event.get("browser_exfil_data") or {}
    head_pose_data = event.get("headPoseData") or event.get("head_pose_data") or {}
    browser_exfil_boost = compute_browser_exfil_boost(browser_exfil_data)
    phone_boost = float(event.get("phoneBoost", 0.0) or 0.0)
    head_pose_boost_value = event.get("headPoseBoost", 0.0)
    head_pose_breakdown = event.get("headPoseBoostBreakdown") or {}
    if isinstance(head_pose_boost_value, dict):
        head_pose_total = float(head_pose_boost_value.get("total", 0.0) or 0.0)
        if not head_pose_breakdown and isinstance(head_pose_boost_value, dict):
            head_pose_breakdown = {
                "layer1Boost": float(head_pose_boost_value.get("layer1", 0.0) or 0.0),
                "layer2Boost": float(head_pose_boost_value.get("layer2", 0.0) or 0.0),
                "layer3Boost": float(head_pose_boost_value.get("layer3", 0.0) or 0.0),
                "rawCombined": float(head_pose_boost_value.get("rawCombined", head_pose_total) or head_pose_total),
                "ceilingApplied": bool(head_pose_boost_value.get("ceilingApplied", False)),
            }
    else:
        head_pose_total = float(head_pose_boost_value or 0.0)
    collusion_boost = float(event.get("collusionBoost", 0.0) or 0.0)
    its_score_raw = float(prediction["its_score"])
    its_score_final = min(1.0, its_score_raw + phone_boost + head_pose_total + collusion_boost + zero_day_boost + dna_boost + browser_exfil_boost)
    result = {
        "eventId": event.get("eventId"),
        "employeeId": event.get("employeeId"),
        "employeeName": event.get("employeeName"),
        "sessionId": event.get("sessionId"),
        "its_score": round(its_score_final, 4),
        "itsScoreRaw": round(its_score_raw, 4),
        "itsScoreFinal": round(its_score_final, 4),
        "phoneBoost": round(phone_boost, 4),
        "headPoseBoost": {
            "total": round(head_pose_total, 4),
            "layer1": round(float(head_pose_breakdown.get("layer1Boost", 0.0) or 0.0), 4),
            "layer2": round(float(head_pose_breakdown.get("layer2Boost", 0.0) or 0.0), 4),
            "layer3": round(float(head_pose_breakdown.get("layer3Boost", 0.0) or 0.0), 4),
            "rawCombined": round(float(head_pose_breakdown.get("rawCombined", head_pose_total) or head_pose_total), 4),
            "ceilingApplied": bool(head_pose_breakdown.get("ceilingApplied", False)),
        },
        "headPoseData": head_pose_data,
        "collusionBoost": round(collusion_boost, 4),
        "zeroDayBoost": round(zero_day_boost, 4),
        "zeroDayResult": zero_day_result,
        "dnaBoost": round(dna_boost, 4),
        "dnaResult": dna_result,
        "browserExfilBoost": round(browser_exfil_boost, 4),
        "browserExfilData": browser_exfil_data,
        "breach": bool(its_score_final >= MODEL_THRESHOLD),
        "timestamp": event.get("timestamp") or datetime.utcnow().isoformat() + "Z",
        "features": metrics,
        "featureVector": prediction.get("feature_vector") or [],
        "keystrokeDNA": dna_payload,
    }
    safe_produce(ITS_SCORES_TOPIC, result)
    print(
        f"[ML] Scored {event.get('employeeId')}: "
        f"ITS={its_score_final:.4f} breach={bool(result['breach'])} "
        f"zd=+{zero_day_boost:.2f} dna=+{dna_boost:.2f} exfil=+{browser_exfil_boost:.2f}"
    )


def kafka_behavioral_worker() -> None:
    run_consumer_loop(
        BEHAVIORAL_EVENTS_TOPIC,
        "ml-model-group",
        lambda m: json.loads(m.decode("utf-8")),
        _handle_behavioral_message,
        "behavioral_kafka_consumer_started",
    )


@app.route("/health", methods=["GET"])
def health_check():
    return jsonify({"status": "ok", "features": 20, "model": "random_forest_20f"})


@app.route("/feature-names", methods=["GET"])
def feature_names():
    return jsonify({"success": True, "features": LOADED_FEATURES})


@app.route("/metrics", methods=["GET"])
def metrics():
    return jsonify(PROCESS_METRICS)


@app.route("/predict", methods=["POST"])
def predict():
    PROCESS_METRICS["requests_total"] += 1
    data = request.get_json(silent=True) or {}

    if isinstance(data.get("features"), list):
        features = data["features"]
        if len(features) != 20:
            return jsonify({"error": f"Expected 20 features, got {len(features)}"}), 400
        try:
            return jsonify(_single_payload_response(predict_single({"features": features})))
        except RuntimeError as exc:
            return jsonify({"error": str(exc)}), 503

    records = data.get("records", [])
    if not records:
        return jsonify({"error": "No records provided"}), 400

    predictions = []
    for record in records:
        try:
            pred = predict_single(record.get("features", {}) or {})
        except RuntimeError as exc:
            return jsonify({"error": str(exc)}), 503
        predictions.append(
            {
                "recordId": record.get("recordId"),
                "predicted_its_score": pred["its_score"],
                "its_score": pred["its_score"],
                "risk_class": pred["risk_class"],
                "breach": pred["breach"],
                "model_used": pred["model_used"],
                "model_version": pred["model_version"],
                "feature_schema_version": pred["feature_schema_version"],
                "missing_features": pred["missing_features"],
                "unknown_features_count": pred["unknown_features_count"],
                "risk_factors": pred["risk_factors"],
                "top_risk_factors": pred["top_risk_factors"],
            }
        )

    return jsonify(
        {
            "batchId": data.get("batchId", "unknown"),
            "predictions": predictions,
            "modelVersion": "random_forest_20f",
            "feature_schema_version": FEATURE_SCHEMA["feature_schema_version"],
            "message": f"Processed {len(predictions)} records",
        }
    )


@app.route("/predict/single", methods=["POST"])
def predict_single_endpoint():
    PROCESS_METRICS["requests_total"] += 1
    payload = request.get_json(silent=True) or {}
    if isinstance(payload.get("features"), list):
        features = payload["features"]
        if len(features) != 20:
            return jsonify({"error": f"Expected 20 features, got {len(features)}"}), 400
    try:
        return jsonify(_single_payload_response(predict_single(payload)))
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 503


@app.route("/model/info", methods=["GET"])
def model_info():
    return jsonify(
        {
            "modelVersion": "random_forest_20f",
            "feature_schema_version": FEATURE_SCHEMA["feature_schema_version"],
            "features": LOADED_FEATURES,
            "threshold": MODEL_THRESHOLD,
            "breach_threshold_source": "model_config.json",
            "probability_power": MODEL_PROBABILITY_POWER,
            "description": "20-feature Random Forest insider threat model",
        }
    )


if __name__ == "__main__":
    kafka_thread = threading.Thread(target=kafka_worker, daemon=True, name="consumer-ml-its-requests")
    kafka_thread.start()
    behavioral_thread = threading.Thread(target=kafka_behavioral_worker, daemon=True, name="consumer-behavioral-events")
    behavioral_thread.start()
    print("Starting AdminView ML Model Server...")
    print("Model Version: random_forest_20f")
    print("Health Check: http://localhost:8000/health")
    print("Metrics: http://localhost:8000/metrics")
    print("Prediction Endpoint: http://localhost:8000/predict")
    print("Single Prediction Endpoint: http://localhost:8000/predict/single")
    print("Feature Names Endpoint: http://localhost:8000/feature-names")
    app.run(host="0.0.0.0", port=8000, debug=False, use_reloader=False)
