from flask import Flask, request, jsonify
import pandas as pd
import joblib
import logging
import os
import threading
import json
from datetime import datetime
from kafka import KafkaConsumer, KafkaProducer
from feature_pipeline import load_feature_schema, vectorize_features
from calibration import get_calibrator

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logging.getLogger("kafka").setLevel(logging.WARNING)
logging.getLogger("werkzeug").setLevel(logging.WARNING)

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "insider_threat_rf_model.pkl")

model = joblib.load(MODEL_PATH)
logger.info('Trained Random Forest model loaded.')

FEATURE_SCHEMA = load_feature_schema()
FEATURES = FEATURE_SCHEMA["ordered_features"]
FEATURE_SCHEMA_VERSION = FEATURE_SCHEMA["feature_schema_version"]
CALIBRATOR = get_calibrator()

KAFKA_BROKERS = os.getenv("KAFKA_BROKERS", "localhost:9092")
KAFKA_REQUEST_TOPIC = os.getenv("KAFKA_REQUEST_TOPIC", "ml-its-requests")
KAFKA_RESPONSE_TOPIC = os.getenv("KAFKA_RESPONSE_TOPIC", "ml-its-responses")
KAFKA_GROUP_ID = os.getenv("KAFKA_CONSUMER_GROUP_ID", "adminview-ml-consumer")
MODEL_VERSION = os.getenv("ML_MODEL_VERSION", "rf_v1")


def _risk_level(score):
    if score >= 0.85:
        return "critical"
    if score >= 0.7:
        return "high"
    if score >= 0.3:
        return "medium"
    return "low"


def _top_risk_factors(ordered_dict, top_n=3):
    importances = getattr(model, "feature_importances_", None)
    if importances is None:
        return []
    factors = []
    for idx, feature in enumerate(FEATURES):
        feature_meta = FEATURE_SCHEMA["features"].get(feature, {})
        max_val = float(feature_meta.get("max", 1.0) or 1.0)
        normalized = min(1.0, abs(float(ordered_dict.get(feature, 0.0))) / max(1.0, max_val))
        contribution = float(importances[idx]) * normalized
        if contribution <= 0:
            continue
        factors.append({
            "feature": feature,
            "group": feature_meta.get("group", "unknown"),
            "contribution": round(contribution, 4),
        })
    factors.sort(key=lambda item: item["contribution"], reverse=True)
    return factors[:top_n]


def predict_single(payload_or_features):
    ordered_dict, missing_features, unknown_features = vectorize_features(payload_or_features, FEATURE_SCHEMA)
    if unknown_features:
        logger.info(
            "unknown_features_ignored",
            extra={"unknown_features": unknown_features[:20]},
        )
    frame = pd.DataFrame([ordered_dict], columns=FEATURES)
    raw_score = float(model.predict_proba(frame)[0][1])
    calibrated_score = float(CALIBRATOR.calibrate(raw_score))
    top_risk_factors = _top_risk_factors(ordered_dict)
    confidence = max(0.3, 1.0 - (len(missing_features) / max(1, len(FEATURES))))
    return {
        "raw_score": round(raw_score, 4),
        "calibrated_score": round(calibrated_score, 4),
        "risk_level": _risk_level(calibrated_score),
        "risk_class": 1 if calibrated_score >= 0.5 else 0,
        "top_risk_factors": top_risk_factors,
        "ordered_features": ordered_dict,
        "missing_features": missing_features,
        "unknown_features": unknown_features,
        "confidence": round(confidence, 3),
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

        logger.info("Kafka consumer started.")

        for message in consumer:
            try:
                payload = message.value
                data = json.loads(payload)
                correlation_id = data.get("correlationId")
                reply_to = data.get("replyTo") or KAFKA_RESPONSE_TOPIC
                body = data.get("payload", {})

                response = {"correlationId": correlation_id, "payload": {}}

                # Batch mode (for processLatestData)
                if "records" in body:
                    batch_id = body.get("batchId", "unknown")
                    records = body.get("records", [])
                    predictions = []
                    for record in records:
                        features = record.get("features", {})
                        prediction = predict_single(features)
                        predictions.append({
                            "recordId": record.get("recordId"),
                            "predicted_its_score": prediction["calibrated_score"],
                            "risk_class": prediction["risk_class"],
                            "message": "Prediction from trained Random Forest model",
                            "rf_raw_score": prediction["raw_score"],
                            "rf_calibrated_score": prediction["calibrated_score"],
                            "feature_schema_version": FEATURE_SCHEMA_VERSION,
                            "missing_features": prediction["missing_features"],
                            "top_risk_factors": prediction["top_risk_factors"],
                        })

                    response["payload"] = {
                        "batchId": batch_id,
                        "predictions": predictions,
                        "modelVersion": MODEL_VERSION,
                        "message": f"Processed {len(records)} records",
                    }
                else:
                    # Single tracking payload
                    prediction = predict_single(body)
                    response["payload"] = {
                        "itsScore": prediction["calibrated_score"],
                        "riskLevel": prediction["risk_level"],
                        "confidence": prediction["confidence"],
                        "riskFactors": prediction["top_risk_factors"],
                        "modelVersion": MODEL_VERSION,
                        "rf_raw_score": prediction["raw_score"],
                        "rf_calibrated_score": prediction["calibrated_score"],
                        "feature_schema_version": FEATURE_SCHEMA_VERSION,
                        "missing_features": prediction["missing_features"],
                    }

                producer.send(reply_to, value=json.dumps(response))
                producer.flush()
            except Exception as e:
                logger.error(f"Kafka processing error: {e}")

    except Exception as e:
        logger.error(f"Kafka worker failed to start: {e}")

@app.route('/health', methods=['GET'])
def health_check():
    return jsonify({
        'status': 'healthy',
        'service': 'AdminView ML Model',
        'version': MODEL_VERSION,
        'timestamp': datetime.now().isoformat()
    })

@app.route('/predict', methods=['POST'])
def predict():
    data = request.get_json()
    if not data:
        return jsonify({'error': 'No data provided'}), 400

    batch_id = data.get('batchId', 'unknown')
    records = data.get('records', [])
    
    if not records:
        return jsonify({'error': 'No records provided'}), 400

    logger.info(f"Processing batch {batch_id} with {len(records)} records")

    predictions = []
    for record in records:
        features = record.get('features', {})
        prediction = predict_single(features)

        predictions.append({
            'recordId': record.get('recordId'),
            'predicted_its_score': prediction["calibrated_score"],
            'risk_class': prediction["risk_class"],
            'message': 'Prediction from trained Random Forest model',
            'rf_raw_score': prediction["raw_score"],
            'rf_calibrated_score': prediction["calibrated_score"],
            'feature_schema_version': FEATURE_SCHEMA_VERSION,
            'missing_features': prediction["missing_features"],
            'top_risk_factors': prediction["top_risk_factors"],
        })
    
    logger.info(f"Successfully processed {len(predictions)} predictions")
    
    return jsonify({
        'batchId': batch_id,
        'predictions': predictions,
        'modelVersion': MODEL_VERSION,
        'feature_schema_version': FEATURE_SCHEMA_VERSION,
        'message': f'Processed {len(records)} records'
    })

@app.route('/model/info', methods=['GET'])
def model_info():
    return jsonify({
        'modelVersion': MODEL_VERSION,
        'feature_schema_version': FEATURE_SCHEMA_VERSION,
        'calibrator_version': CALIBRATOR.version,
        'description': 'Random Forest-based insider threat detection model',
        'features': FEATURES
    })

if __name__ == '__main__':
    kafka_thread = threading.Thread(target=kafka_worker, daemon=True)
    kafka_thread.start()
    print("Starting AdminView ML Model Server...")
    print(f"Model Version: {MODEL_VERSION}")
    print("Health Check: http://localhost:8000/health")
    print("Prediction Endpoint: http://localhost:8000/predict")
    print("Model Info: http://localhost:8000/model/info")

    debug_mode = os.getenv("ML_DEBUG", "false").lower() == "true"
    app.run(host='0.0.0.0', port=8000, debug=debug_mode, use_reloader=False)
