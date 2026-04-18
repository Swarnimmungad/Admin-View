from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List, Sequence

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

MODELS_DIR = Path(__file__).resolve().parent / "models"
MODEL_PATH = MODELS_DIR / "isolation_forest.pkl"
SCALER_PATH = MODELS_DIR / "iso_scaler.pkl"
CONTAMINATION_RATE = 0.05
MIN_TRAINING_SAMPLES = 100
N_ESTIMATORS = 200

_cached_model: IsolationForest | None = None
_cached_scaler: StandardScaler | None = None
_cached_mtime: float | None = None


def _ensure_models_dir() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)


def _as_array(session_vectors: Sequence[Sequence[float]]) -> np.ndarray:
    array = np.asarray(session_vectors, dtype=np.float64)
    if array.ndim != 2 or array.shape[1] != 20:
        raise ValueError("Isolation Forest expects a 2D array of 20-feature vectors")
    return array


def _load_cached() -> tuple[IsolationForest | None, StandardScaler | None]:
    global _cached_model, _cached_scaler, _cached_mtime
    if not MODEL_PATH.exists() or not SCALER_PATH.exists():
        return None, None

    latest_mtime = max(MODEL_PATH.stat().st_mtime, SCALER_PATH.stat().st_mtime)
    if _cached_model is not None and _cached_scaler is not None and _cached_mtime == latest_mtime:
        return _cached_model, _cached_scaler

    _cached_model = joblib.load(MODEL_PATH)
    _cached_scaler = joblib.load(SCALER_PATH)
    _cached_mtime = latest_mtime
    return _cached_model, _cached_scaler


def train_isolation_forest(session_vectors: Sequence[Sequence[float]]) -> Dict[str, Any]:
    vectors = _as_array(session_vectors)
    _ensure_models_dir()

    scaler = StandardScaler()
    scaled_vectors = scaler.fit_transform(vectors)
    model = IsolationForest(
        n_estimators=N_ESTIMATORS,
        contamination=CONTAMINATION_RATE,
        random_state=42,
        max_samples="auto",
        bootstrap=True,
    )
    model.fit(scaled_vectors)

    joblib.dump(model, MODEL_PATH)
    joblib.dump(scaler, SCALER_PATH)

    global _cached_model, _cached_scaler, _cached_mtime
    _cached_model = model
    _cached_scaler = scaler
    _cached_mtime = max(MODEL_PATH.stat().st_mtime, SCALER_PATH.stat().st_mtime)

    return {
        "trained": True,
        "n_samples": int(vectors.shape[0]),
        "contamination": CONTAMINATION_RATE,
    }


def score_session(feature_vector: Sequence[float]) -> Dict[str, Any]:
    if not MODEL_PATH.exists() or not SCALER_PATH.exists():
        return {
            "anomalyScore": 0.5,
            "isAnomaly": False,
            "rawDecisionScore": 0.0,
            "modelReady": False,
        }

    model, scaler = _load_cached()
    if model is None or scaler is None:
        return {
            "anomalyScore": 0.5,
            "isAnomaly": False,
            "rawDecisionScore": 0.0,
            "modelReady": False,
        }

    vector = np.asarray(feature_vector, dtype=np.float64).reshape(1, -1)
    if vector.shape[1] != 20:
        raise ValueError("Isolation Forest scoring expects a 20-feature vector")
    scaled = scaler.transform(vector)
    raw_score = float(model.decision_function(scaled)[0])
    normalised = 1.0 - ((raw_score + 0.5) / 1.0)
    normalised = max(0.0, min(1.0, normalised))
    prediction = int(model.predict(scaled)[0])
    return {
        "anomalyScore": round(normalised, 4),
        "isAnomaly": prediction == -1,
        "rawDecisionScore": round(raw_score, 6),
        "modelReady": True,
    }


def retrain_if_needed(employee_id: str, db_session_vectors: Sequence[Sequence[float]]) -> Dict[str, Any]:
    vectors = list(db_session_vectors)
    if len(vectors) < MIN_TRAINING_SAMPLES:
        return {"trained": False, "reason": "insufficient_samples", "n_samples": len(vectors)}

    if MODEL_PATH.exists():
        age_seconds = max(0.0, float(os.path.getmtime(MODEL_PATH)))
        if (time_now := __import__("time").time()) - age_seconds < 24 * 60 * 60:
            return {"trained": False, "reason": "recent_model_available", "n_samples": len(vectors)}

    result = train_isolation_forest(vectors)
    print(f"[IsolationForest] {__import__('datetime').datetime.utcnow().isoformat()} retrained for {employee_id} using {len(vectors)} sessions")
    return result


def status() -> Dict[str, Any]:
    model_exists = MODEL_PATH.exists() and SCALER_PATH.exists()
    last_trained = None
    if model_exists:
        last_trained = __import__("datetime").datetime.utcfromtimestamp(MODEL_PATH.stat().st_mtime).isoformat() + "Z"
    return {
        "modelExists": model_exists,
        "lastTrained": last_trained,
        "nEstimators": N_ESTIMATORS,
        "contamination": CONTAMINATION_RATE,
    }
