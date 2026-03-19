from __future__ import annotations

import csv
import json
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import train_test_split


BASE_DIR = Path(__file__).resolve().parents[1]
ARTIFACTS_DIR = BASE_DIR / "artifacts"
DATASET_PATH = BASE_DIR / "data" / "behavioral_dataset_20f.csv"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
FEATURE_NAMES_PATH = ARTIFACTS_DIR / "feature_names.json"
MODEL_CONFIG_PATH = ARTIFACTS_DIR / "model_config.json"
OUTPUT_CSV_PATH = ARTIFACTS_DIR / "threshold_sweep.csv"


def main() -> None:
    model = joblib.load(MODEL_PATH)
    scaler = joblib.load(SCALER_PATH)
    feature_names = json.loads(FEATURE_NAMES_PATH.read_text(encoding="utf-8"))
    model_config = json.loads(MODEL_CONFIG_PATH.read_text(encoding="utf-8"))
    probability_power = float(model_config.get("probability_power", 1.0))

    dataset = pd.read_csv(DATASET_PATH)
    X = dataset[feature_names]
    y = dataset["label"]
    _, X_test_raw, _, y_test = train_test_split(
        X,
        y,
        test_size=0.20,
        random_state=42,
        stratify=y,
    )
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=UserWarning)
        X_test_scaled = scaler.transform(X_test_raw)
        raw_y_proba = model.predict_proba(X_test_scaled)[:, 1]
    y_proba = np.power(raw_y_proba, probability_power)

    rows: list[dict[str, float]] = []
    best_threshold = 0.5
    best_f1 = -1.0
    best_locked_f1 = 0.0

    for threshold in np.arange(0.40, 0.96, 0.01):
        y_pred = (y_proba >= threshold).astype(int)
        tn, fp, fn, tp = confusion_matrix(y_test, y_pred).ravel()
        precision = precision_score(y_test, y_pred, zero_division=0)
        recall = recall_score(y_test, y_pred, zero_division=0)
        f1_value = f1_score(y_test, y_pred, zero_division=0)
        false_positive_rate = fp / max(1, fp + tn)
        true_positive_rate = tp / max(1, tp + fn)
        row = {
            "threshold": round(float(threshold), 2),
            "precision": round(float(precision), 6),
            "recall": round(float(recall), 6),
            "f1": round(float(f1_value), 6),
            "false_positive_rate": round(float(false_positive_rate), 6),
            "true_positive_rate": round(float(true_positive_rate), 6),
        }
        rows.append(row)
        if f1_value > best_f1:
            best_f1 = float(f1_value)
            best_threshold = float(threshold)
        if abs(threshold - 0.70) < 1e-9:
            best_locked_f1 = float(f1_value)

    OUTPUT_CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_CSV_PATH.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    print(",".join(rows[0].keys()))
    for row in rows:
        print(",".join(str(row[key]) for key in row.keys()))

    print(f"Best F1 threshold: {best_threshold:.2f} | F1: {best_f1:.4f}")
    print(f"Locked threshold: 0.70 | F1: {best_locked_f1:.4f}")
    print(f"Saved CSV: {OUTPUT_CSV_PATH}")


if __name__ == "__main__":
    main()
