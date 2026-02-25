import json
import math
from pathlib import Path
from typing import Optional

import joblib


BASE_DIR = Path(__file__).resolve().parent
CALIBRATOR_MODEL_PATH = BASE_DIR / "artifacts" / "rf_calibrator.pkl"
CALIBRATION_PARAMS_PATH = BASE_DIR / "artifacts" / "calibration_params_v1.json"


def _sigmoid(z: float) -> float:
    z = max(-60.0, min(60.0, z))
    return 1.0 / (1.0 + math.exp(-z))


class ScoreCalibrator:
    def __init__(self):
        self.model = None
        self.params = {"method": "platt", "version": "v1", "a": 6.0, "b": -4.0}
        self._load()

    def _load(self):
        if CALIBRATOR_MODEL_PATH.exists():
            self.model = joblib.load(CALIBRATOR_MODEL_PATH)
        if CALIBRATION_PARAMS_PATH.exists():
            with open(CALIBRATION_PARAMS_PATH, "r", encoding="utf-8") as f:
                self.params = json.load(f)

    def calibrate(self, raw_score: float) -> float:
        raw = float(max(0.0, min(1.0, raw_score)))
        if self.model is not None:
            if hasattr(self.model, "predict_proba"):
                calibrated = float(self.model.predict_proba([[raw]])[0][1])
                return max(0.0, min(1.0, calibrated))
            if hasattr(self.model, "predict"):
                calibrated = float(self.model.predict([raw])[0])
                return max(0.0, min(1.0, calibrated))

        method = (self.params.get("method") or "platt").lower()
        if method == "platt":
            a = float(self.params.get("a", 6.0))
            b = float(self.params.get("b", -4.0))
            return max(0.0, min(1.0, _sigmoid(a * raw + b)))

        return raw

    @property
    def version(self) -> str:
        return str(self.params.get("version", "v1"))


def get_calibrator() -> ScoreCalibrator:
    return ScoreCalibrator()

