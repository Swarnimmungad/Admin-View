import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import pandas as pd


BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
RF_MODEL_PATH = BASE_DIR / "insider_threat_rf_model.pkl"
CATBOOST_MODEL_PATH = ARTIFACTS_DIR / "catboost_model.cbm"
CATBOOST_MODEL_FALLBACK_PATH = ARTIFACTS_DIR / "catboost_model.pkl"
ANOMALY_MODEL_PATH = ARTIFACTS_DIR / "isolation_forest.pkl"
MANIFEST_PATH = ARTIFACTS_DIR / "manifest.json"


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "y", "on"}


class ModelSelectionPolicy:
    def __init__(self):
        self.primary_model = (os.getenv("MODEL_PRIMARY", "catboost") or "catboost").strip().lower()
        self.fallback_model = (os.getenv("MODEL_FALLBACK", "rf") or "rf").strip().lower()
        self.enforce_primary = _env_bool("MODEL_ENFORCE_PRIMARY", True)
        self.allow_fallback = _env_bool("MODEL_ALLOW_FALLBACK", True)

    def as_dict(self):
        return {
            "primary_model": self.primary_model,
            "fallback_model": self.fallback_model,
            "enforce_primary": self.enforce_primary,
            "allow_fallback": self.allow_fallback,
        }


class SupervisedModelManager:
    def __init__(self, feature_schema_version: str, feature_names: List[str], policy: Optional[ModelSelectionPolicy] = None):
        self.feature_schema_version = feature_schema_version
        self.feature_names = feature_names
        self.policy = policy or ModelSelectionPolicy()
        self.rf_model = None
        self.catboost_model = None
        self.rf_loaded = False
        self.catboost_loaded = False
        self.catboost_ready = False
        self.degraded = False
        self.catboost_error = None
        self.model_versions = {"rf": "unknown", "catboost": "unknown"}
        self._manifest = self._load_manifest()
        self._load_models()

    def _load_manifest(self):
        if not MANIFEST_PATH.exists():
            return {}
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def _schema_match(self):
        manifest_schema = (
            self._manifest.get("feature_schema_version")
            or self._manifest.get("meta", {}).get("feature_schema_version")
        )
        if not manifest_schema:
            return True
        return str(manifest_schema) == str(self.feature_schema_version)

    def _run_self_test(self, model):
        try:
            probe = pd.DataFrame([[0.0 for _ in self.feature_names]], columns=self.feature_names)
            _ = model.predict_proba(probe)
            return True
        except Exception as exc:
            self.catboost_error = f"self_test_failed: {exc}"
            return False

    def _load_rf(self):
        try:
            self.rf_model = joblib.load(RF_MODEL_PATH)
            self.rf_loaded = True
            self.model_versions["rf"] = str(self._manifest.get("model_version", "rf"))
        except Exception as exc:
            self.rf_loaded = False
            self.rf_model = None
            self.catboost_error = str(exc)

    def _load_catboost(self):
        if not self._schema_match():
            self.catboost_error = "feature_schema_version_mismatch"
            self.catboost_loaded = False
            self.catboost_ready = False
            return

        try:
            from catboost import CatBoostClassifier  # type: ignore

            if CATBOOST_MODEL_PATH.exists():
                model = CatBoostClassifier()
                model.load_model(str(CATBOOST_MODEL_PATH))
                self.catboost_model = model
                self.catboost_loaded = True
                self.catboost_ready = self._run_self_test(model)
                self.model_versions["catboost"] = str(self._manifest.get("model_version", "catboost"))
                return

            if CATBOOST_MODEL_FALLBACK_PATH.exists():
                model = joblib.load(CATBOOST_MODEL_FALLBACK_PATH)
                self.catboost_model = model
                self.catboost_loaded = True
                self.catboost_ready = self._run_self_test(model)
                self.model_versions["catboost"] = str(self._manifest.get("model_version", "catboost"))
                return

            self.catboost_error = "artifact_missing"
            self.catboost_loaded = False
            self.catboost_ready = False
        except Exception as exc:
            self.catboost_error = str(exc)
            self.catboost_loaded = False
            self.catboost_ready = False

    def _load_models(self):
        self._load_rf()
        self._load_catboost()
        if self.policy.primary_model == "catboost" and self.policy.enforce_primary and not self.catboost_ready:
            self.degraded = True

    def should_fail_fast(self):
        return (
            self.policy.primary_model == "catboost"
            and self.policy.enforce_primary
            and not self.catboost_ready
            and not self.policy.allow_fallback
        )

    def health_snapshot(self):
        return {
            "catboost_loaded": self.catboost_loaded,
            "catboost_ready": self.catboost_ready,
            "rf_loaded": self.rf_loaded,
            "primary_model": self.policy.primary_model,
            "fallback_model": self.policy.fallback_model,
            "enforce_primary": self.policy.enforce_primary,
            "allow_fallback": self.policy.allow_fallback,
            "degraded": self.degraded,
            "catboost_error": self.catboost_error,
        }

    def _predict_with(self, model_name: str, frame: pd.DataFrame):
        if model_name == "catboost":
            model = self.catboost_model
        else:
            model = self.rf_model
        if model is None:
            raise RuntimeError(f"{model_name}_not_loaded")
        return float(model.predict_proba(frame)[0][1])

    def predict_supervised(self, frame: pd.DataFrame):
        warnings = []
        primary = self.policy.primary_model
        fallback = self.policy.fallback_model
        primary_available = self.catboost_ready if primary == "catboost" else self.rf_loaded
        rf_available = self.rf_loaded

        if primary_available:
            try:
                score = self._predict_with(primary, frame)
                return {
                    "score": score,
                    "model_used": primary,
                    "model_version": self.model_versions.get(primary, "unknown"),
                    "fallback_used": False,
                    "warnings": warnings,
                    "primary_available": primary_available,
                    "rf_available": rf_available,
                }
            except Exception as exc:
                warnings.append(f"primary_scoring_failed:{exc}")

        if self.policy.allow_fallback and fallback != primary:
            fallback_available = self.rf_loaded if fallback == "rf" else self.catboost_ready
            if fallback_available:
                score = self._predict_with(fallback, frame)
                return {
                    "score": score,
                    "model_used": fallback,
                    "model_version": self.model_versions.get(fallback, "unknown"),
                    "fallback_used": True,
                    "warnings": warnings,
                    "primary_available": primary_available,
                    "rf_available": rf_available,
                }

        if self.policy.enforce_primary:
            raise RuntimeError("primary_model_unavailable")

        if self.rf_loaded:
            score = self._predict_with("rf", frame)
            warnings.append("fallback_to_rf_non_policy")
            return {
                "score": score,
                "model_used": "rf",
                "model_version": self.model_versions.get("rf", "unknown"),
                "fallback_used": True,
                "warnings": warnings,
                "primary_available": primary_available,
                "rf_available": rf_available,
            }

        raise RuntimeError("no_supervised_model_available")

    def feature_importances(self, model_used: str = "rf"):
        model = self.catboost_model if model_used == "catboost" else self.rf_model
        importances = getattr(model, "feature_importances_", None) if model is not None else None
        if importances is None and model_used == "catboost" and model is not None:
            try:
                importances = model.get_feature_importance()
            except Exception:
                importances = None
        if importances is None and self.rf_model is not None:
            importances = getattr(self.rf_model, "feature_importances_", None)
        return importances


def load_anomaly_model():
    if not ANOMALY_MODEL_PATH.exists():
        return None
    try:
        return joblib.load(ANOMALY_MODEL_PATH)
    except Exception:
        return None


def _sha256(path: Path) -> str:
    if not path.exists():
        return ""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8192), b""):
            h.update(chunk)
    return h.hexdigest()


def write_manifest(model_version: str, feature_schema_version: str, extra: Dict[str, Any]):
    ARTIFACTS_DIR.mkdir(exist_ok=True)
    payload = {
        "created_at": datetime.utcnow().isoformat() + "Z",
        "model_version": model_version,
        "feature_schema_version": feature_schema_version,
        "artifacts": {
            "rf_model": {"path": str(RF_MODEL_PATH.name), "sha256": _sha256(RF_MODEL_PATH)},
            "catboost_model": {"path": str(CATBOOST_MODEL_PATH.name), "sha256": _sha256(CATBOOST_MODEL_PATH)},
            "anomaly_model": {"path": str(ANOMALY_MODEL_PATH.name), "sha256": _sha256(ANOMALY_MODEL_PATH)},
        },
        "meta": extra,
    }
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
