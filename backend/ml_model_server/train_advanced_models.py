import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.model_selection import train_test_split


BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "features" / "feature_schema_v1.json"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
METRICS_PATH = ARTIFACTS_DIR / "training_metrics.json"
RF_MODEL_PATH = BASE_DIR / "insider_threat_rf_model.pkl"
ANOMALY_MODEL_PATH = ARTIFACTS_DIR / "isolation_forest.pkl"
CATBOOST_MODEL_PATH = ARTIFACTS_DIR / "catboost_model.cbm"
CATBOOST_MODEL_FALLBACK_PATH = ARTIFACTS_DIR / "catboost_model.pkl"


def load_feature_order():
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema = json.load(f)
    return schema["ordered_features"], schema["feature_schema_version"]


def generate_synthetic_data(n_samples=3000):
    np.random.seed(42)
    data = pd.DataFrame(
        {
            "typing_speed": np.random.normal(58, 15, n_samples),
            "mouse_speed": np.random.normal(280, 80, n_samples),
            "usb_data_volume": np.random.exponential(12, n_samples),
            "file_access_frequency": np.random.poisson(9, n_samples),
            "session_duration": np.random.normal(110, 55, n_samples),
            "copy_paste_count": np.random.poisson(6, n_samples),
            "presence_status": np.random.choice([0, 1], n_samples, p=[0.06, 0.94]),
            "suspicious_devices": np.random.poisson(0.15, n_samples),
            "anomaly_score": np.random.uniform(0, 1, n_samples),
        }
    )
    risk = (
        (data["usb_data_volume"] > 50)
        | (data["file_access_frequency"] > 22)
        | ((data["presence_status"] == 0) & (data["anomaly_score"] > 0.6))
        | (data["suspicious_devices"] > 0)
        | (data["anomaly_score"] > 0.75)
    ).astype(int)
    data["risk"] = risk
    return data


def train():
    ARTIFACTS_DIR.mkdir(exist_ok=True)
    features, schema_version = load_feature_order()
    df = generate_synthetic_data()
    X = df[features]
    y = df["risk"]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.3, random_state=42, stratify=y)

    rf = RandomForestClassifier(n_estimators=200, random_state=42)
    rf.fit(X_train, y_train)
    rf_prob = rf.predict_proba(X_test)[:, 1]
    rf_pred = (rf_prob >= 0.5).astype(int)

    anomaly = IsolationForest(contamination=0.1, random_state=42)
    anomaly.fit(X_train[y_train == 0])

    metrics = {
        "created_at": pd.Timestamp.utcnow().isoformat(),
        "feature_schema_version": schema_version,
        "rf": {
            "auc": float(roc_auc_score(y_test, rf_prob)),
            "accuracy": float(accuracy_score(y_test, rf_pred)),
        },
        "catboost": {"trained": False},
    }

    joblib.dump(rf, RF_MODEL_PATH)
    joblib.dump(anomaly, ANOMALY_MODEL_PATH)

    try:
        from catboost import CatBoostClassifier

        cat = CatBoostClassifier(iterations=250, depth=6, learning_rate=0.08, verbose=False, random_seed=42)
        cat.fit(X_train, y_train)
        cat_prob = cat.predict_proba(X_test)[:, 1]
        cat_pred = (cat_prob >= 0.5).astype(int)
        cat.save_model(str(CATBOOST_MODEL_PATH))
        joblib.dump(cat, CATBOOST_MODEL_FALLBACK_PATH)
        metrics["catboost"] = {
            "trained": True,
            "auc": float(roc_auc_score(y_test, cat_prob)),
            "accuracy": float(accuracy_score(y_test, cat_pred)),
        }
    except Exception as exc:
        metrics["catboost"] = {"trained": False, "reason": str(exc)}

    with open(METRICS_PATH, "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    train()
