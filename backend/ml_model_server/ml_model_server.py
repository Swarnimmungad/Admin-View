from flask import Flask, request, jsonify
import numpy as np
import pandas as pd
import joblib
import logging
import os
import threading
import json
from datetime import datetime
from kafka import KafkaConsumer, KafkaProducer

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logging.getLogger("kafka").setLevel(logging.WARNING)
logging.getLogger("werkzeug").setLevel(logging.WARNING)

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "insider_threat_rf_model.pkl")

model = joblib.load(MODEL_PATH)
logger.info('Trained Random Forest model loaded.')


FEATURES = [
    'typing_speed',
    'mouse_speed',
    'usb_data_volume',
    'file_access_frequency',
    'session_duration',
    'copy_paste_count',
    'presence_status',
    'suspicious_devices',
    'anomaly_score'
]

FEATURE_BOUNDS = {
    "typing_speed": (0, 220),
    "mouse_speed": (0, 1600),
    "usb_data_volume": (0, 10000),
    "file_access_frequency": (0, 500),
    "session_duration": (0, 1440),
    "copy_paste_count": (0, 2000),
    "presence_status": (0, 1),
    "suspicious_devices": (0, 50),
    "anomaly_score": (0, 1),
}

KAFKA_BROKERS = os.getenv("KAFKA_BROKERS", "localhost:9092")
KAFKA_REQUEST_TOPIC = os.getenv("KAFKA_REQUEST_TOPIC", "ml-its-requests")
KAFKA_RESPONSE_TOPIC = os.getenv("KAFKA_RESPONSE_TOPIC", "ml-its-responses")
KAFKA_GROUP_ID = os.getenv("KAFKA_CONSUMER_GROUP_ID", "adminview-ml-consumer")
MODEL_VERSION = os.getenv("ML_MODEL_VERSION", "rf_v1")


def extract_features_from_payload(payload):
    features = {
        'typing_speed': payload.get('keystrokeDynamics', {}).get('typingSpeed', 0),
        'mouse_speed': payload.get('mouseMovement', {}).get('speed', 0),
        'usb_data_volume': payload.get('externalDeviceActivity', {}).get('usbDataVolume', 0),
        'file_access_frequency': payload.get('fileSystemActivity', {}).get('accessFrequency', 0),
        'session_duration': payload.get('sessionData', {}).get('duration', 0),
        'copy_paste_count': payload.get('systemUsage', {}).get('copyPasteActivity', 0),
        'presence_status': 1 if payload.get('cameraIntegration', {}).get('userPresent', True) else 0,
        'suspicious_devices': len(payload.get('externalDeviceActivity', {}).get('suspiciousDevices', [])),
        'anomaly_score': payload.get('visualMonitoring', {}).get('contentRiskScore', 0),
    }
    for key, (lower, upper) in FEATURE_BOUNDS.items():
        raw = features.get(key, 0)
        try:
            numeric = float(raw)
        except Exception:
            numeric = 0.0
        if numeric < lower:
            numeric = lower
        if numeric > upper:
            numeric = upper
        features[key] = numeric
    return features


def predict_single(features_dict):
    ordered = {feat: features_dict.get(feat, 0) for feat in FEATURES}
    frame = pd.DataFrame([ordered], columns=FEATURES)
    risk_prob = float(model.predict_proba(frame)[0][1])
    return round(risk_prob, 3)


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
                        risk_prob = predict_single(features)
                        predictions.append({
                            "recordId": record.get("recordId"),
                            "predicted_its_score": risk_prob,
                            "risk_class": 1 if risk_prob >= 0.5 else 0,
                            "message": "Prediction from trained Random Forest model",
                        })

                    response["payload"] = {
                        "batchId": batch_id,
                        "predictions": predictions,
                        "modelVersion": MODEL_VERSION,
                        "message": f"Processed {len(records)} records",
                    }
                else:
                    # Single tracking payload
                    features = extract_features_from_payload(body)
                    risk_prob = predict_single(features)
                    response["payload"] = {
                        "itsScore": risk_prob,
                        "riskLevel": "critical" if risk_prob >= 0.85 else ("high" if risk_prob >= 0.7 else ("medium" if risk_prob >= 0.3 else "low")),
                        "confidence": 0.9,
                        "riskFactors": [],
                        "modelVersion": MODEL_VERSION,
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
        ordered = {feat: features.get(feat, 0) for feat in FEATURES}
        frame = pd.DataFrame([ordered], columns=FEATURES)
        risk_prob = float(model.predict_proba(frame)[0][1])  
        risk_class = int(model.predict(frame)[0])            

        predictions.append({
            'recordId': record.get('recordId'),
            'predicted_its_score': round(risk_prob, 3),
            'risk_class': risk_class,
            'message': 'Prediction from trained Random Forest model'
        })
    
    logger.info(f"Successfully processed {len(predictions)} predictions")
    
    return jsonify({
        'batchId': batch_id,
        'predictions': predictions,
        'modelVersion': MODEL_VERSION,
        'message': f'Processed {len(records)} records'
    })

@app.route('/model/info', methods=['GET'])
def model_info():
    return jsonify({
        'modelVersion': MODEL_VERSION,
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
