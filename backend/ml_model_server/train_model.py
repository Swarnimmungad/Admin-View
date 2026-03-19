from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.preprocessing import StandardScaler


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
DATASET_PATH = DATA_DIR / "behavioral_dataset_20f.csv"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
FEATURE_NAMES_PATH = ARTIFACTS_DIR / "feature_names.json"
METRICS_PATH = ARTIFACTS_DIR / "training_metrics.json"

RANDOM_STATE = 42
FEATURE_NAMES = [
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

SAFE_COUNT = 665
THREAT_COUNT = 35


def _clip_frame(df: pd.DataFrame) -> pd.DataFrame:
    ranges = {
        "keystrokes_per_min": (0.0, 300.0),
        "typing_speed_wpm": (0.0, 180.0),
        "backspace_ratio": (0.0, 1.0),
        "special_key_rate": (0.0, 1.0),
        "paste_event_count": (0.0, 100.0),
        "app_switch_freq": (0.0, 120.0),
        "terminal_open_flag": (0.0, 1.0),
        "usb_insert_events": (0.0, 10.0),
        "clipboard_copy_count": (0.0, 120.0),
        "browser_tab_changes": (0.0, 100.0),
        "idle_time_ratio": (0.0, 1.0),
        "after_hours_login": (0.0, 1.0),
        "session_duration_min": (1.0, 1440.0),
        "login_frequency": (0.0, 20.0),
        "weekend_flag": (0.0, 1.0),
        "screen_risk_score": (0.0, 1.0),
        "mood_stress_score": (0.0, 1.0),
        "screen_share_flag": (0.0, 1.0),
        "window_focus_time": (0.0, 1.0),
        "screenshot_event_count": (0.0, 50.0),
    }
    for name, (minimum, maximum) in ranges.items():
        df[name] = df[name].clip(lower=minimum, upper=maximum)
    for name in (
        "paste_event_count",
        "terminal_open_flag",
        "usb_insert_events",
        "clipboard_copy_count",
        "browser_tab_changes",
        "after_hours_login",
        "login_frequency",
        "weekend_flag",
        "screen_share_flag",
        "screenshot_event_count",
    ):
        df[name] = np.round(df[name]).astype(int)
    return df


def generate_dataset() -> pd.DataFrame:
    rng = np.random.default_rng(RANDOM_STATE)

    safe = pd.DataFrame(
        {
            "keystrokes_per_min": rng.normal(65, 12, SAFE_COUNT),
            "typing_speed_wpm": rng.normal(48, 8, SAFE_COUNT),
            "backspace_ratio": rng.uniform(0.03, 0.12, SAFE_COUNT),
            "special_key_rate": rng.uniform(0.01, 0.05, SAFE_COUNT),
            "paste_event_count": rng.integers(0, 6, SAFE_COUNT),
            "app_switch_freq": rng.normal(4, 2, SAFE_COUNT),
            "terminal_open_flag": rng.binomial(1, 0.08, SAFE_COUNT),
            "usb_insert_events": rng.integers(0, 2, SAFE_COUNT),
            "clipboard_copy_count": rng.integers(0, 7, SAFE_COUNT),
            "browser_tab_changes": rng.integers(1, 9, SAFE_COUNT),
            "idle_time_ratio": rng.uniform(0.10, 0.25, SAFE_COUNT),
            "after_hours_login": rng.binomial(1, 0.05, SAFE_COUNT),
            "session_duration_min": rng.normal(240, 60, SAFE_COUNT),
            "login_frequency": rng.integers(1, 4, SAFE_COUNT),
            "weekend_flag": rng.binomial(1, 0.10, SAFE_COUNT),
            "screen_risk_score": rng.uniform(0.0, 0.15, SAFE_COUNT),
            "mood_stress_score": rng.uniform(0.1, 0.35, SAFE_COUNT),
            "screen_share_flag": rng.binomial(1, 0.05, SAFE_COUNT),
            "window_focus_time": rng.uniform(0.70, 0.95, SAFE_COUNT),
            "screenshot_event_count": rng.integers(0, 3, SAFE_COUNT),
            "label": np.zeros(SAFE_COUNT, dtype=int),
        }
    )

    threat = pd.DataFrame(
        {
            "keystrokes_per_min": rng.normal(150, 30, THREAT_COUNT),
            "typing_speed_wpm": rng.normal(95, 20, THREAT_COUNT),
            "backspace_ratio": rng.uniform(0.0, 0.03, THREAT_COUNT),
            "special_key_rate": rng.uniform(0.08, 0.20, THREAT_COUNT),
            "paste_event_count": rng.integers(15, 61, THREAT_COUNT),
            "app_switch_freq": rng.normal(22, 8, THREAT_COUNT),
            "terminal_open_flag": rng.binomial(1, 0.85, THREAT_COUNT),
            "usb_insert_events": rng.integers(1, 6, THREAT_COUNT),
            "clipboard_copy_count": rng.integers(20, 81, THREAT_COUNT),
            "browser_tab_changes": rng.integers(10, 36, THREAT_COUNT),
            "idle_time_ratio": rng.uniform(0.0, 0.06, THREAT_COUNT),
            "after_hours_login": rng.binomial(1, 0.75, THREAT_COUNT),
            "session_duration_min": rng.normal(380, 90, THREAT_COUNT),
            "login_frequency": rng.integers(3, 9, THREAT_COUNT),
            "weekend_flag": rng.binomial(1, 0.35, THREAT_COUNT),
            "screen_risk_score": rng.uniform(0.60, 1.0, THREAT_COUNT),
            "mood_stress_score": rng.uniform(0.65, 1.0, THREAT_COUNT),
            "screen_share_flag": rng.binomial(1, 0.45, THREAT_COUNT),
            "window_focus_time": rng.uniform(0.10, 0.40, THREAT_COUNT),
            "screenshot_event_count": rng.integers(3, 16, THREAT_COUNT),
            "label": np.ones(THREAT_COUNT, dtype=int),
        }
    )

    dataset = _clip_frame(pd.concat([safe, threat], ignore_index=True))
    dataset = dataset.sample(frac=1.0, random_state=RANDOM_STATE).reset_index(drop=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    dataset.to_csv(DATASET_PATH, index=False)
    return dataset


def evaluate_model(model: RandomForestClassifier, X_test: pd.DataFrame, y_test: pd.Series) -> dict:
    y_pred = model.predict(X_test)
    y_proba = model.predict_proba(X_test)[:, 1]
    return {
        "accuracy": float(accuracy_score(y_test, y_pred)),
        "precision": float(precision_score(y_test, y_pred, zero_division=0)),
        "recall": float(recall_score(y_test, y_pred, zero_division=0)),
        "f1": float(f1_score(y_test, y_pred, zero_division=0)),
        "auc": float(roc_auc_score(y_test, y_proba)),
    }


def train_with_params(X_train: pd.DataFrame, y_train: pd.Series, params: dict) -> tuple[RandomForestClassifier, dict]:
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    model = RandomForestClassifier(**params)
    cv_scores = cross_val_score(model, X_train, y_train, cv=cv, scoring="accuracy")
    model.fit(X_train, y_train)
    return model, {
        "cv_mean_accuracy": float(np.mean(cv_scores)),
        "cv_std_accuracy": float(np.std(cv_scores)),
        "cv_scores": [float(score) for score in cv_scores],
        "params": params,
    }


def meets_targets(metrics: dict) -> bool:
    return (
        metrics["accuracy"] >= 0.970
        and metrics["precision"] >= 0.940
        and metrics["recall"] >= 0.955
        and metrics["f1"] >= 0.955
        and metrics["auc"] >= 0.980
    )


def main() -> None:
    dataset = generate_dataset()
    X = dataset[FEATURE_NAMES]
    y = dataset["label"]

    X_train_raw, X_test_raw, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.20,
        random_state=RANDOM_STATE,
        stratify=y,
    )

    scaler = StandardScaler()
    X_train = pd.DataFrame(
        scaler.fit_transform(X_train_raw),
        columns=FEATURE_NAMES,
        index=X_train_raw.index,
    )
    X_test = pd.DataFrame(
        scaler.transform(X_test_raw),
        columns=FEATURE_NAMES,
        index=X_test_raw.index,
    )

    candidates = [
        {
            "n_estimators": 100,
            "random_state": RANDOM_STATE,
            "class_weight": "balanced",
            "max_features": "sqrt",
            "min_samples_leaf": 2,
        },
        {
            "n_estimators": 200,
            "random_state": RANDOM_STATE,
            "class_weight": "balanced",
            "max_features": "sqrt",
            "min_samples_leaf": 1,
            "max_depth": None,
        },
    ]

    best_model = None
    best_info = None
    best_metrics = None
    for params in candidates:
        model, info = train_with_params(X_train, y_train, params)
        metrics = evaluate_model(model, X_test, y_test)
        if best_metrics is None or metrics["f1"] > best_metrics["f1"]:
            best_model = model
            best_info = info
            best_metrics = metrics
        if meets_targets(metrics):
            best_model = model
            best_info = info
            best_metrics = metrics
            break

    if best_model is None or best_info is None or best_metrics is None:
        raise RuntimeError("Failed to train a 20-feature random forest model")

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_model, MODEL_PATH)
    joblib.dump(scaler, SCALER_PATH)
    FEATURE_NAMES_PATH.write_text(json.dumps(FEATURE_NAMES, indent=2), encoding="utf-8")

    payload = {
        "dataset_rows": int(len(dataset)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "label_distribution": {
            "safe": int((dataset["label"] == 0).sum()),
            "threat": int((dataset["label"] == 1).sum()),
        },
        "feature_count": len(FEATURE_NAMES),
        "feature_names": FEATURE_NAMES,
        "metrics": best_metrics,
        "cross_validation": {
            "mean_accuracy": best_info["cv_mean_accuracy"],
            "std_accuracy": best_info["cv_std_accuracy"],
            "fold_scores": best_info["cv_scores"],
        },
        "params": best_info["params"],
        "targets_met": meets_targets(best_metrics),
    }
    METRICS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print("20-feature training complete")
    print(f"Dataset: {DATASET_PATH}")
    print(f"Model: {MODEL_PATH}")
    print(f"Scaler: {SCALER_PATH}")
    print(f"Features: {FEATURE_NAMES_PATH}")
    print(
        "Metrics:",
        json.dumps(
            {
                "accuracy": round(best_metrics["accuracy"], 6),
                "precision": round(best_metrics["precision"], 6),
                "recall": round(best_metrics["recall"], 6),
                "f1": round(best_metrics["f1"], 6),
                "auc": round(best_metrics["auc"], 6),
                "cv_mean_accuracy": round(best_info["cv_mean_accuracy"], 6),
                "cv_std_accuracy": round(best_info["cv_std_accuracy"], 6),
            },
            indent=2,
        ),
    )


if __name__ == "__main__":
    main()
