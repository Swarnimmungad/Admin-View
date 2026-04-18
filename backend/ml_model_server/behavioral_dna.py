from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List

import numpy as np

DNA_STORE_PATH = Path(__file__).resolve().parent / "dna_profiles"
MIN_SESSIONS_FOR_PROFILE = 30
SIMILARITY_THRESHOLD = 0.72
DNA_VECTOR_SIZE = 8
PROFILE_VERSION = 1

DNA_KEYS = [
    "meanDigraphLatency",
    "stdDigraphLatency",
    "medianDigraphLatency",
    "meanBurstLength",
    "burstCount",
    "pauseFrequency",
    "meanPauseDuration",
    "meanBackspaceInterval",
]


def _ensure_store() -> None:
    DNA_STORE_PATH.mkdir(parents=True, exist_ok=True)


def _profile_path(employee_id: str) -> Path:
    safe = "".join(ch for ch in str(employee_id) if ch.isalnum() or ch in ("-", "_")) or "unknown"
    return DNA_STORE_PATH / f"{safe}.json"


def _vectorize(dnav: Dict[str, Any] | Iterable[Any]) -> np.ndarray:
    if isinstance(dnav, dict):
        values = [float(dnav.get(key, 0.0) or 0.0) for key in DNA_KEYS]
    else:
        values = [float(value or 0.0) for value in dnav]
    vector = np.asarray(values, dtype=np.float64)
    if vector.shape[0] != DNA_VECTOR_SIZE:
        raise ValueError(f"Behavioral DNA expects {DNA_VECTOR_SIZE} features")
    return vector


def _load_profile(employee_id: str) -> Dict[str, Any] | None:
    path = _profile_path(employee_id)
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _save_profile(employee_id: str, profile: Dict[str, Any]) -> None:
    _ensure_store()
    _profile_path(employee_id).write_text(json.dumps(profile, indent=2), encoding="utf-8")


def build_dna_profile(employee_id: str, session_dna_vectors: List[Dict[str, Any]]) -> Dict[str, Any]:
    if len(session_dna_vectors) < MIN_SESSIONS_FOR_PROFILE:
        return {"built": False, "reason": "insufficient_sessions", "sessionCount": len(session_dna_vectors)}

    vectors = np.vstack([_vectorize(item) for item in session_dna_vectors])
    profile = {
        "employeeId": employee_id,
        "profileMean": np.mean(vectors, axis=0).tolist(),
        "profileStd": np.std(vectors, axis=0).tolist(),
        "sessionCount": int(vectors.shape[0]),
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "version": PROFILE_VERSION,
    }
    _save_profile(employee_id, profile)
    return {"built": True, "sessionCount": int(vectors.shape[0])}


def _cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom <= 1e-12:
        return 1.0
    return float(np.dot(a, b) / denom)


def match_dna(employee_id: str, current_dna_vector: Dict[str, Any]) -> Dict[str, Any]:
    profile = _load_profile(employee_id)
    if not profile:
        return {"similarityScore": 1.0, "isMatch": True, "profileReady": False, "meanZScore": 0.0, "sessionCount": 0}

    current_vector = _vectorize(current_dna_vector)
    profile_mean = np.asarray(profile.get("profileMean", []), dtype=np.float64)
    profile_std = np.asarray(profile.get("profileStd", []), dtype=np.float64)
    if profile_mean.shape[0] != DNA_VECTOR_SIZE or profile_std.shape[0] != DNA_VECTOR_SIZE:
        return {"similarityScore": 1.0, "isMatch": True, "profileReady": False, "meanZScore": 0.0, "sessionCount": int(profile.get("sessionCount", 0) or 0)}

    similarity = max(0.0, min(1.0, _cosine_similarity(current_vector, profile_mean)))
    z_scores = np.abs(current_vector - profile_mean) / (profile_std + 1e-6)
    mean_z_score = float(np.mean(z_scores))
    is_match = similarity >= SIMILARITY_THRESHOLD and mean_z_score < 3.0
    return {
        "similarityScore": round(similarity, 4),
        "isMatch": bool(is_match),
        "meanZScore": round(mean_z_score, 4),
        "profileReady": True,
        "sessionCount": int(profile.get("sessionCount", 0) or 0),
    }


def update_dna_profile(employee_id: str, new_dna_vector: Dict[str, Any]) -> Dict[str, Any]:
    profile = _load_profile(employee_id)
    if not profile:
        return {"updated": False, "reason": "profile_missing"}

    session_count = int(profile.get("sessionCount", 0) or 0)
    if session_count >= 200:
        return {"updated": False, "reason": "profile_mature", "sessionCount": session_count}

    alpha = 0.05
    current = _vectorize(new_dna_vector)
    profile_mean = np.asarray(profile.get("profileMean", []), dtype=np.float64)
    profile_std = np.asarray(profile.get("profileStd", []), dtype=np.float64)
    if profile_mean.shape[0] != DNA_VECTOR_SIZE or profile_std.shape[0] != DNA_VECTOR_SIZE:
        return {"updated": False, "reason": "profile_invalid"}

    new_mean = ((1.0 - alpha) * profile_mean) + (alpha * current)
    deviation = current - new_mean
    new_std = np.sqrt(((1.0 - alpha) * np.square(profile_std)) + (alpha * np.square(deviation)))

    profile["profileMean"] = new_mean.tolist()
    profile["profileStd"] = new_std.tolist()
    profile["sessionCount"] = session_count + 1
    profile["updatedAt"] = datetime.now(timezone.utc).isoformat()
    _save_profile(employee_id, profile)
    return {"updated": True, "sessionCount": profile["sessionCount"]}


def status(employee_id: str) -> Dict[str, Any]:
    profile = _load_profile(employee_id)
    if not profile:
        return {"profileReady": False}
    return {
        "profileReady": True,
        "sessionCount": int(profile.get("sessionCount", 0) or 0),
        "builtAt": profile.get("builtAt"),
        "updatedAt": profile.get("updatedAt"),
        "version": int(profile.get("version", PROFILE_VERSION) or PROFILE_VERSION),
    }
