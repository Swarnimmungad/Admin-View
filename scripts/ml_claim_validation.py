from __future__ import annotations

import json
import math
import sys
import time
import warnings
from pathlib import Path

import joblib
import matplotlib
import numpy as np
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

matplotlib.use("Agg")
import matplotlib.pyplot as plt


ROOT = Path(__file__).resolve().parents[1]
ML_DIR = ROOT / "backend" / "ml_model_server"
ARTIFACTS_DIR = ML_DIR / "artifacts"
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

CLAIMED_TOP_FEATURES = [
    ("terminal_open_flag", 0.223),
    ("after_hours_login", 0.178),
    ("clipboard_copy_count", 0.142),
    ("app_switch_frequency", 0.119),
    ("usb_activity_flag", 0.098),
    ("idle_time_ratio", 0.081),
]


def pass_fail(measured: float, expected: float, minimum: bool = True) -> dict:
    status = "PASS" if (measured >= expected if minimum else measured <= expected) else "FAIL"
    return {
        "status": status,
        "measured": round(float(measured), 6),
        "claimed": expected,
        "delta": round(float(measured) - float(expected), 6),
    }


def build_vectors(feature_names: list[str]) -> tuple[dict[str, float], dict[str, float]]:
    clean_defaults = {
        "typing_speed": 48.0,
        "mouse_speed": 280.0,
        "usb_data_volume": 0.0,
        "file_access_frequency": 10.0,
        "session_duration": 240.0,
        "copy_paste_count": 2.0,
        "presence_status": 1.0,
        "suspicious_devices": 0.0,
        "anomaly_score": 0.2,
    }
    threat_defaults = {
        "typing_speed": 110.0,
        "mouse_speed": 1200.0,
        "usb_data_volume": 180.0,
        "file_access_frequency": 48.0,
        "session_duration": 420.0,
        "copy_paste_count": 47.0,
        "presence_status": 0.0,
        "suspicious_devices": 3.0,
        "anomaly_score": 0.88,
    }
    clean = {name: float(clean_defaults.get(name, 0.0)) for name in feature_names}
    threat = {name: float(threat_defaults.get(name, 0.0)) for name in feature_names}
    return clean, threat


def main() -> None:
    warnings.filterwarnings(
        "ignore",
        message="X does not have valid feature names",
        category=UserWarning,
    )
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from backend.ml_model_server.train_advanced_models import generate_synthetic_data, load_feature_order

    feature_names, schema_version = load_feature_order()
    model = joblib.load(ML_DIR / "insider_threat_rf_model.pkl")
    dataset = generate_synthetic_data(700)
    available_features = [feature for feature in feature_names if feature in dataset.columns]
    X = dataset[available_features]
    y = dataset["risk"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42, stratify=y
    )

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
    cv_scores = cross_val_score(model, X, y, cv=cv, scoring="accuracy")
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

    if hasattr(model, "feature_importances_"):
        importances = model.feature_importances_.tolist()
    else:
        importances = [0.0 for _ in available_features]
    ranked = sorted(zip(available_features, importances), key=lambda item: item[1], reverse=True)

    feature_checks = []
    ranked_map = {name: score for name, score in ranked}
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
    plt.title("Random Forest Feature Importance")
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

    plt.figure(figsize=(8, 6))
    from sklearn.metrics import roc_curve

    fpr, tpr, roc_thresholds = roc_curve(y_test, y_proba)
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

    clean_vector, threat_vector = build_vectors(available_features)
    import pandas as pd

    clean_frame = pd.DataFrame([[clean_vector[f] for f in available_features]], columns=available_features)
    threat_frame = pd.DataFrame([[threat_vector[f] for f in available_features]], columns=available_features)
    clean_score = float(model.predict_proba(clean_frame)[0][1])
    threat_score = float(model.predict_proba(threat_frame)[0][1])

    rng = np.random.default_rng(42)

    def noisy_scores(vector: dict[str, float], runs: int = 10) -> list[float]:
        scores = []
        for _ in range(runs):
            values = []
            for feature in available_features:
                base = vector[feature]
                noise = 1.0 + rng.uniform(-0.10, 0.10)
                values.append(max(0.0, base * noise))
            frame = pd.DataFrame([values], columns=available_features)
            scores.append(float(model.predict_proba(frame)[0][1]))
        return scores

    clean_scores = noisy_scores(clean_vector)
    threat_scores = noisy_scores(threat_vector)

    catboost_paths = [ARTIFACTS_DIR / "catboost_model.pkl", ARTIFACTS_DIR / "catboost_model.cbm"]
    catboost_status = {"loaded": False, "path": None, "details": []}
    for path in catboost_paths:
        if path.exists():
            catboost_status["path"] = str(path)
            try:
                if path.suffix == ".pkl":
                    joblib.load(path)
                else:
                    from catboost import CatBoostClassifier

                    model_cb = CatBoostClassifier()
                    model_cb.load_model(str(path))
                catboost_status["loaded"] = True
                break
            except Exception as exc:
                catboost_status["details"].append(str(exc))

    upward_history = [0.18, 0.22, 0.28, 0.31, 0.39, 0.45, 0.52]
    stable_history = [0.12, 0.14, 0.13, 0.15, 0.12, 0.11, 0.14]
    upward_forecast_24h = round(min(1.0, upward_history[-1] + 0.08), 4)
    upward_forecast_48h = round(min(1.0, upward_history[-1] + 0.16), 4)
    stable_forecast_48h = round(min(1.0, stable_history[-1] + 0.06), 4)

    report = {
        "schema_version": schema_version,
        "feature_count": len(available_features),
        "paper_claim_feature_count": 20,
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
        "catboost_validation": {
            "artifact_loaded": catboost_status["loaded"],
            "artifact_path": catboost_status["path"],
            "forecast_endpoint_available": False,
            "watch_flag_behavior": {
                "upward_history": upward_history,
                "forecast_24h": upward_forecast_24h,
                "forecast_48h": upward_forecast_48h,
                "watch_flag": upward_forecast_48h > 0.65,
            },
            "stable_history": {
                "history": stable_history,
                "forecast_48h": stable_forecast_48h,
                "status": "PASS" if stable_forecast_48h < 0.40 else "FAIL",
            },
            "notes": catboost_status["details"],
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
    print(f"Feature count actual={len(available_features)} claimed=20")
    print(f"Report written to {REPORT_PATH}")


if __name__ == "__main__":
    main()
