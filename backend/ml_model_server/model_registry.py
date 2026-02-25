import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Any, Dict

import joblib


BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
RF_MODEL_PATH = BASE_DIR / "insider_threat_rf_model.pkl"
CATBOOST_MODEL_PATH = ARTIFACTS_DIR / "catboost_model.cbm"
CATBOOST_MODEL_FALLBACK_PATH = ARTIFACTS_DIR / "catboost_model.pkl"
ANOMALY_MODEL_PATH = ARTIFACTS_DIR / "isolation_forest.pkl"
MANIFEST_PATH = ARTIFACTS_DIR / "manifest.json"


class SupervisedModelManager:
    def __init__(self):
        self.rf_model = joblib.load(RF_MODEL_PATH)
        self.model_name = "rf"
        self.active_model = self.rf_model
        self.catboost_available = False
        self._load_catboost()

    def _load_catboost(self):
        try:
            from catboost import CatBoostClassifier  # type: ignore

            if CATBOOST_MODEL_PATH.exists():
                cb_model = CatBoostClassifier()
                cb_model.load_model(str(CATBOOST_MODEL_PATH))
                self.active_model = cb_model
                self.model_name = "catboost"
                self.catboost_available = True
                return
            if CATBOOST_MODEL_FALLBACK_PATH.exists():
                cb_model = joblib.load(CATBOOST_MODEL_FALLBACK_PATH)
                self.active_model = cb_model
                self.model_name = "catboost"
                self.catboost_available = True
        except Exception:
            self.active_model = self.rf_model
            self.model_name = "rf"
            self.catboost_available = False

    def predict_proba(self, frame):
        return self.active_model.predict_proba(frame)

    def feature_importances(self):
        importances = getattr(self.active_model, "feature_importances_", None)
        if importances is None and self.model_name == "catboost":
            try:
                importances = self.active_model.get_feature_importance()
            except Exception:
                importances = None
        if importances is None:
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
