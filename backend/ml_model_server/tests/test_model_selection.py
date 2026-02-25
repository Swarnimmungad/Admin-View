import sys
from pathlib import Path

import pandas as pd


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from model_registry import ModelSelectionPolicy, SupervisedModelManager


class DummyModel:
    def __init__(self, score=0.4):
        self.score = score
        self.feature_importances_ = [0.1] * 9

    def predict_proba(self, frame):
        return [[1 - self.score, self.score]]


def _frame():
    columns = [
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
    return pd.DataFrame([[0.0] * len(columns)], columns=columns)


def test_catboost_primary_used_when_ready():
    policy = ModelSelectionPolicy()
    policy.primary_model = "catboost"
    policy.fallback_model = "rf"
    policy.enforce_primary = True
    policy.allow_fallback = True

    manager = SupervisedModelManager("v1", _frame().columns.tolist(), policy=policy)
    manager.catboost_ready = True
    manager.catboost_loaded = True
    manager.catboost_model = DummyModel(score=0.7)
    manager.rf_loaded = True
    manager.rf_model = DummyModel(score=0.2)
    result = manager.predict_supervised(_frame())
    assert result["model_used"] == "catboost"


def test_fallback_to_rf_when_catboost_unavailable_and_allowed():
    policy = ModelSelectionPolicy()
    policy.primary_model = "catboost"
    policy.fallback_model = "rf"
    policy.enforce_primary = True
    policy.allow_fallback = True

    manager = SupervisedModelManager("v1", _frame().columns.tolist(), policy=policy)
    manager.catboost_ready = False
    manager.catboost_loaded = False
    manager.rf_loaded = True
    manager.rf_model = DummyModel(score=0.2)

    result = manager.predict_supervised(_frame())
    assert result["model_used"] == "rf"
    assert result["fallback_used"] is True


def test_enforce_primary_without_fallback_raises():
    policy = ModelSelectionPolicy()
    policy.primary_model = "catboost"
    policy.fallback_model = "rf"
    policy.enforce_primary = True
    policy.allow_fallback = False

    manager = SupervisedModelManager("v1", _frame().columns.tolist(), policy=policy)
    manager.catboost_ready = False
    manager.catboost_loaded = False
    manager.rf_loaded = True
    manager.rf_model = DummyModel(score=0.2)

    raised = False
    try:
        manager.predict_supervised(_frame())
    except RuntimeError:
        raised = True
    assert raised is True
