import json
import math
from pathlib import Path

import joblib


BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"


def _sigmoid(z: float) -> float:
    z = max(-60.0, min(60.0, z))
    return 1.0 / (1.0 + math.exp(-z))


class ScoreCalibrator:
    def __init__(self, model_name: str):
        self.model_name = model_name
        self.model = None
        self.params = {"method": "platt", "version": "v1", "a": 6.0, "b": -4.0}
        self._load()

    @property
    def model_path(self):
        return ARTIFACTS_DIR / f"{self.model_name}_calibrator.pkl"

    @property
    def params_path(self):
        return ARTIFACTS_DIR / f"{self.model_name}_calibration_params_v1.json"

    def _load(self):
        if self.model_path.exists():
            self.model = joblib.load(self.model_path)
        if self.params_path.exists():
            with open(self.params_path, "r", encoding="utf-8") as f:
                self.params = json.load(f)
        # Backward compatibility for existing RF file name
        legacy = ARTIFACTS_DIR / "calibration_params_v1.json"
        if self.model_name == "rf" and legacy.exists() and not self.params_path.exists():
            with open(legacy, "r", encoding="utf-8") as f:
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


class CalibrationRegistry:
    def __init__(self):
        self.calibrators = {
            "rf": ScoreCalibrator("rf"),
            "catboost": ScoreCalibrator("catboost"),
        }

    def calibrate(self, model_name: str, raw_score: float) -> float:
        calibrator = self.calibrators.get(model_name) or self.calibrators["rf"]
        return calibrator.calibrate(raw_score)

    def versions(self):
        return {name: cal.version for name, cal in self.calibrators.items()}


def get_calibration_registry() -> CalibrationRegistry:
    return CalibrationRegistry()
