from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import joblib
import matplotlib
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

matplotlib.use("Agg")
import matplotlib.pyplot as plt


ROOT = Path(__file__).resolve().parents[1]
ML_DIR = ROOT / "backend" / "ml_model_server"
ARTIFACTS_DIR = ML_DIR / "artifacts"
DATASET_PATH = ML_DIR / "data" / "behavioral_dataset_20f.csv"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
FEATURE_NAMES_PATH = ARTIFACTS_DIR / "feature_names.json"
REPORT_PATH = ML_DIR / "ml_validation_report.json"
FEATURE_CHART_PATH = ML_DIR / "feature_importance_chart.png"
ROC_CURVE_PATH = ML_DIR / "roc_curve.png"


CLAIMS = {
    "accuracy": 0.973,
    "precision": 0.948,
    "recall": 0.961,
    "f1": 0.961,
    "auc": 0.987,
    "latency_ms": 0.73,
    "cv_mean": 0.971,
    "cv_std_max": 0.010,
    "threshold": 0.70,
}

CONTRACT_FEATURES = [
    "keystrokes_per_min",
    "typing_speed_wpm",
    "backspace_ratio",
    "special_key_rate",
    "paste_event_count",
    "app_switch_freq",
    "terminal_open_flag",
    "usb_insert_events",
    "clipboard_copy_count",
    "browser_tab_changes",
    "idle_time_ratio",
    "after_hours_login",
    "session_duration_min",
    "login_frequency",
    "weekend_flag",
    "screen_risk_score",
    "mood_stress_score",
    "screen_share_flag",
    "window_focus_time",
    "screenshot_event_count",
]

CLAIMED_TOP_FEATURES = [
    ("terminal_open_flag", 0.223),
    ("after_hours_login", 0.178),
    ("clipboard_copy_count", 0.142),
    ("app_switch_freq", 0.119),
    ("usb_insert_events", 0.098),
    ("idle_time_ratio", 0.081),
]

LEGACY_FEATURES = [
    "typing_speed",
    "mouse_speed",
    "usb_data_volume",
    "file_access_frequency",
    "session_duration",
    "copy_paste_count",
    "presence_status",
    "suspicious_devices",
    "anomaly_score",
]


def pass_fail(measured: float, expected: float, minimum: bool = True) -> dict:
    status = "PASS" if (measured >= expected if minimum else measured <= expected) else "FAIL"
    return {
        "status": status,
        "measured": round(float(measured), 6),
        "claimed": expected,
        "delta": round(float(measured) - float(expected), 6),
    }


def build_vectors() -> tuple[list[float], list[float]]:
    clean = [
        65, 48, 0.05, 0.02, 1, 3, 0, 0, 2, 4,
        0.15, 0, 240, 1, 0, 0.0, 0.2, 0, 0.85, 0,
    ]
    threat = [
        180, 110, 0.01, 0.12, 47, 28, 1, 3, 47, 22,
        0.02, 1, 420, 5, 0, 1.0, 0.88, 1, 0.22, 8,
    ]
    return clean, threat


def main() -> None:
    if not MODEL_PATH.exists() or not SCALER_PATH.exists() or not FEATURE_NAMES_PATH.exists():
        raise SystemExit("20-feature model artifacts missing. Run backend/ml_model_server/train_model.py first.")
    if not DATASET_PATH.exists():
        raise SystemExit("20-feature dataset missing. Run backend/ml_model_server/train_model.py first.")

    model = joblib.load(MODEL_PATH)
    scaler = joblib.load(SCALER_PATH)
    feature_names = json.loads(FEATURE_NAMES_PATH.read_text(encoding="utf-8"))
    dataset = pd.read_csv(DATASET_PATH)

    X = dataset[feature_names]
    y = dataset["label"]
    X_train_raw, X_test_raw, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42, stratify=y
    )

    X_train = pd.DataFrame(scaler.transform(X_train_raw), columns=feature_names, index=X_train_raw.index)
    X_test = pd.DataFrame(scaler.transform(X_test_raw), columns=feature_names, index=X_test_raw.index)

    y_pred = model.predict(X_test)
    y_proba = model.predict_proba(X_test)[:, 1]

    metrics = {
        "accuracy": pass_fail(accuracy_score(y_test, y_pred), CLAIMS["accuracy"]),
        "precision": pass_fail(precision_score(y_test, y_pred, zero_division=0), CLAIMS["precision"]),
        "recall": pass_fail(recall_score(y_test, y_pred, zero_division=0), CLAIMS["recall"]),
        "f1": pass_fail(f1_score(y_test, y_pred, zero_division=0), CLAIMS["f1"]),
        "auc": pass_fail(roc_auc_score(y_test, y_proba), CLAIMS["auc"]),
    }

    tn, fp, fn, tp = confusion_matrix(y_test, y_pred).ravel()
    metrics["confusion_matrix"] = {
        "measured": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "claimed": {"tn": 487, "fp": 13, "fn": 8, "tp": 192},
        "status": "PASS" if (tn, fp, fn, tp) == (487, 13, 8, 192) else "FAIL",
    }

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_scores = cross_val_score(model, X_train, y_train, cv=cv, scoring="accuracy")
    metrics["cross_validation"] = {
        "mean": pass_fail(float(np.mean(cv_scores)), CLAIMS["cv_mean"]),
        "std": pass_fail(float(np.std(cv_scores)), CLAIMS["cv_std_max"], minimum=False),
        "folds": [round(float(score), 6) for score in cv_scores],
    }

    sample = X_test.iloc[[0]]
    started = time.perf_counter()
    for _ in range(1000):
        model.predict(sample)
    latency_ms = ((time.perf_counter() - started) / 1000.0) * 1000.0
    metrics["latency_ms"] = pass_fail(latency_ms, 2.0, minimum=False)
    metrics["latency_ms"]["claimed_paper"] = CLAIMS["latency_ms"]

    importances = model.feature_importances_.tolist() if hasattr(model, "feature_importances_") else [0.0] * len(feature_names)
    ranked = sorted(zip(feature_names, importances), key=lambda item: item[1], reverse=True)
    ranked_map = {name: score for name, score in ranked}

    feature_checks = []
    for feature_name, claimed_score in CLAIMED_TOP_FEATURES:
        measured = float(ranked_map.get(feature_name, 0.0))
        feature_checks.append(
            {
                "feature": feature_name,
                "claimed": claimed_score,
                "measured": round(measured, 6),
                "status": "PASS" if abs(measured - claimed_score) <= 0.03 else "FAIL",
            }
        )

    plt.figure(figsize=(10, 6))
    plt.barh([name for name, _ in ranked][::-1], [score for _, score in ranked][::-1], color="#1a9e6e")
    plt.xlabel("Importance")
    plt.ylabel("Feature")
    plt.title("Random Forest 20-Feature Importance")
    plt.tight_layout()
    plt.savefig(FEATURE_CHART_PATH)
    plt.close()

    thresholds = []
    best_threshold = None
    best_f1 = -1.0
    for threshold in np.arange(0.40, 1.00, 0.05):
        predicted = (y_proba >= threshold).astype(int)
        tn_t, fp_t, fn_t, tp_t = confusion_matrix(y_test, predicted).ravel()
        f1_val = f1_score(y_test, predicted, zero_division=0)
        fp_rate = fp_t / max(1, fp_t + tn_t)
        row = {
            "threshold": round(float(threshold), 2),
            "accuracy": round(float(accuracy_score(y_test, predicted)), 6),
            "precision": round(float(precision_score(y_test, predicted, zero_division=0)), 6),
            "recall": round(float(recall_score(y_test, predicted, zero_division=0)), 6),
            "f1": round(float(f1_val), 6),
            "fp_rate": round(float(fp_rate), 6),
        }
        thresholds.append(row)
        if f1_val > best_f1:
            best_f1 = float(f1_val)
            best_threshold = float(threshold)

    fpr, tpr, roc_thresholds = roc_curve(y_test, y_proba)
    plt.figure(figsize=(8, 6))
    plt.plot(fpr, tpr, color="#1a9e6e", label=f"AUC = {metrics['auc']['measured']:.3f}")
    target_threshold = CLAIMS["threshold"]
    idx = int(np.argmin(np.abs(roc_thresholds - target_threshold)))
    plt.scatter(fpr[idx], tpr[idx], color="#ef4444", label=f"Threshold {target_threshold:.2f}")
    plt.plot([0, 1], [0, 1], linestyle="--", color="#888888")
    plt.xlabel("False Positive Rate")
    plt.ylabel("True Positive Rate")
    plt.title("ROC Curve")
    plt.legend()
    plt.tight_layout()
    plt.savefig(ROC_CURVE_PATH)
    plt.close()

    clean_vector, threat_vector = build_vectors()
    clean_frame = pd.DataFrame(scaler.transform(pd.DataFrame([clean_vector], columns=feature_names)), columns=feature_names)
    threat_frame = pd.DataFrame(scaler.transform(pd.DataFrame([threat_vector], columns=feature_names)), columns=feature_names)
    clean_score = float(model.predict_proba(clean_frame)[0][1])
    threat_score = float(model.predict_proba(threat_frame)[0][1])

    rng = np.random.default_rng(42)

    def noisy_scores(vector: list[float], runs: int = 10) -> list[float]:
        scores = []
        for _ in range(runs):
            noisy = []
            for value in vector:
                noise = 1.0 + rng.uniform(-0.10, 0.10)
                noisy.append(max(0.0, float(value) * noise))
            frame = pd.DataFrame(scaler.transform(pd.DataFrame([noisy], columns=feature_names)), columns=feature_names)
            scores.append(float(model.predict_proba(frame)[0][1]))
        return scores

    clean_scores = noisy_scores(clean_vector)
    threat_scores = noisy_scores(threat_vector)

    audit = {
        "model_n_features_in": int(getattr(model, "n_features_in_", 0)),
        "scaler_n_features_in": int(getattr(scaler, "n_features_in_", 0)),
        "stored_feature_names": list(getattr(model, "feature_names_in_", [])) or feature_names,
        "current_present_features": LEGACY_FEATURES,
        "missing_from_legacy_model": [name for name in CONTRACT_FEATURES if name not in LEGACY_FEATURES],
    }

    report = {
        "schema_version": "v20",
        "feature_count": {
            "claimed": 20,
            "measured": len(feature_names),
            "status": "PASS" if len(feature_names) == 20 else "FAIL",
        },
        "audit": audit,
        "paper_claim_session_count": 700,
        "actual_dataset_rows": int(len(dataset)),
        "test_rows": int(len(X_test)),
        "metrics": metrics,
        "feature_importance": {
            "ranked": [{"feature": name, "importance": round(float(score), 6)} for name, score in ranked],
            "claimed_top_6": feature_checks,
        },
        "threshold_validation": {
            "rows": thresholds,
            "best_threshold": round(float(best_threshold or 0.0), 2),
            "best_threshold_status": "PASS"
            if best_threshold is not None and abs(best_threshold - CLAIMS["threshold"]) <= 0.05
            else "FAIL",
            "auc": metrics["auc"],
            "threshold_0_60": next((row for row in thresholds if math.isclose(row["threshold"], 0.60)), None),
        },
        "baseline_behavior": {
            "clean_score": round(clean_score, 6),
            "clean_status": "PASS" if 0.05 <= clean_score <= 0.25 else "FAIL",
            "threat_score": round(threat_score, 6),
            "threat_status": "PASS" if 0.70 <= threat_score <= 1.00 else "FAIL",
            "clean_noise_range": [round(min(clean_scores), 6), round(max(clean_scores), 6)],
            "clean_noise_status": "PASS" if max(clean_scores) < 0.25 else "FAIL",
            "threat_noise_range": [round(min(threat_scores), 6), round(max(threat_scores), 6)],
            "threat_noise_status": "PASS" if min(threat_scores) > 0.65 else "FAIL",
        },
        "generated_files": {
            "report": str(REPORT_PATH),
            "feature_importance_chart": str(FEATURE_CHART_PATH),
            "roc_curve": str(ROC_CURVE_PATH),
        },
    }

    REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("ML Validation Report")
    print("=" * 72)
    print(
        f"FEATURE_COUNT claimed=20 measured={report['feature_count']['measured']} {report['feature_count']['status']}"
    )
    print(f"Legacy audit: present={audit['current_present_features']} missing={audit['missing_from_legacy_model']}")
    for key in ("accuracy", "precision", "recall", "f1", "auc"):
        item = metrics[key]
        print(
            f"{key.upper():<12} measured={item['measured']:.6f} claimed={item['claimed']:.6f} "
            f"delta={item['delta']:+.6f} {item['status']}"
        )
    print(
        f"LATENCY(ms) measured={metrics['latency_ms']['measured']:.6f} "
        f"paper={metrics['latency_ms']['claimed_paper']:.6f} ceiling=2.0 {metrics['latency_ms']['status']}"
    )
    print(
        f"CV mean={metrics['cross_validation']['mean']['measured']:.6f} "
        f"std={metrics['cross_validation']['std']['measured']:.6f} "
        f"threshold_best={report['threshold_validation']['best_threshold']:.2f}"
    )
    print(f"Confusion matrix measured={metrics['confusion_matrix']['measured']} status={metrics['confusion_matrix']['status']}")
    print(f"Report written to {REPORT_PATH}")


if __name__ == "__main__":
    main()
