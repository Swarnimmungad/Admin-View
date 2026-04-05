from __future__ import annotations

import json
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler


BASE_DIR = Path(__file__).resolve().parents[1]
DATASET_PATH = BASE_DIR / "data" / "behavioral_dataset_20f.csv"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
FEATURE_NAMES_PATH = ARTIFACTS_DIR / "feature_names.json"
TRAINING_METRICS_PATH = ARTIFACTS_DIR / "training_metrics.json"
MODEL_CONFIG_PATH = ARTIFACTS_DIR / "model_config.json"
OUTPUT_PATH = ARTIFACTS_DIR / "mood_ablation.json"

MOOD_INDEX = 16
PAPER_CLAIM_GAIN = 0.023
GAIN_PASS_THRESHOLD = 0.010
PAPER_CLAIM_CORRELATION = 0.78
CORRELATION_PASS_THRESHOLD = 0.65


def main() -> None:
    dataset = pd.read_csv(DATASET_PATH)
    feature_names = json.loads(FEATURE_NAMES_PATH.read_text(encoding="utf-8"))
    training_metrics = json.loads(TRAINING_METRICS_PATH.read_text(encoding="utf-8"))
    model_config = json.loads(MODEL_CONFIG_PATH.read_text(encoding="utf-8"))
    probability_power = float(model_config.get("probability_power", 1.0))
    threshold = float(model_config.get("breach_threshold", model_config.get("threshold", 0.70)))

    X = dataset[feature_names].to_numpy(dtype=np.float32)
    y = dataset["label"].to_numpy(dtype=np.int32)
    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.20,
        random_state=42,
        stratify=y,
    )

    full_model = joblib.load(MODEL_PATH)
    full_scaler = joblib.load(SCALER_PATH)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=UserWarning)
        X_test_scaled = full_scaler.transform(X_test)
        y_pred_with_mood = (
            np.power(full_model.predict_proba(X_test_scaled)[:, 1], probability_power) >= threshold
        ).astype(int)
    accuracy_with_mood = float(accuracy_score(y_test, y_pred_with_mood))

    hyperparameters = dict(training_metrics.get("hyperparameters", {}))
    if isinstance(hyperparameters.get("class_weight"), dict):
        hyperparameters["class_weight"] = {
            int(key): value for key, value in hyperparameters["class_weight"].items()
        }
    hyperparameters["n_jobs"] = 1

    X_train_no_mood = np.delete(X_train, MOOD_INDEX, axis=1)
    X_test_no_mood = np.delete(X_test, MOOD_INDEX, axis=1)
    scaler_no_mood = StandardScaler()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=UserWarning)
        X_train_no_mood_scaled = scaler_no_mood.fit_transform(X_train_no_mood)
        X_test_no_mood_scaled = scaler_no_mood.transform(X_test_no_mood)

    no_mood_model = RandomForestClassifier(**hyperparameters)
    no_mood_model.fit(X_train_no_mood_scaled, y_train)
    y_pred_without_mood = no_mood_model.predict(X_test_no_mood_scaled)
    accuracy_without_mood = float(accuracy_score(y_test, y_pred_without_mood))

    mood_gain = accuracy_with_mood - accuracy_without_mood

    high_stress = dataset["mood_stress_score"] > 0.60
    elevated_behaviour = (dataset["clipboard_copy_count"] > 15) | (dataset["app_switch_freq"] > 15)
    high_stress_total = int(high_stress.sum())
    correlation_count = int((high_stress & elevated_behaviour).sum())
    correlation_rate = float(correlation_count / high_stress_total) if high_stress_total else 0.0

    payload = {
        "accuracy_with_mood_feature": round(accuracy_with_mood, 6),
        "accuracy_without_mood_feature": round(accuracy_without_mood, 6),
        "mood_accuracy_gain": round(mood_gain, 6),
        "paper_claim_gain": PAPER_CLAIM_GAIN,
        "gain_pass_threshold": GAIN_PASS_THRESHOLD,
        "mood_gain_status": "PASS" if mood_gain >= GAIN_PASS_THRESHOLD else "FAIL",
        "stress_behaviour_correlation": round(correlation_rate, 6),
        "paper_claim_correlation": PAPER_CLAIM_CORRELATION,
        "correlation_pass_threshold": CORRELATION_PASS_THRESHOLD,
        "correlation_status": "PASS" if correlation_rate >= CORRELATION_PASS_THRESHOLD else "FAIL",
        "high_stress_sessions": high_stress_total,
        "high_stress_with_elevated_behaviour": correlation_count,
        "note": "Gain measured on synthetic dataset. Model A uses deployed 0.70 breach threshold; Model B is a 19-feature RF baseline without mood_stress_score. Real webcam data expected to show larger gain.",
    }
    OUTPUT_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(f"Accuracy with mood feature:    {accuracy_with_mood:.6f}")
    print(f"Accuracy without mood feature: {accuracy_without_mood:.6f}")
    print(f"Mood accuracy gain:           {mood_gain:.6f} (paper claims 0.023)")
    print(f"Stress-behaviour correlation: {correlation_rate:.1%} (paper claims 78%)")
    print(f"Saved: {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
