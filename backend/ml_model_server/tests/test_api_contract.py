import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import ml_model_server
from ml_model_server import app


def test_predict_single_contains_its_score_and_model_used():
    client = app.test_client()
    payload = {"typing_speed": 40, "mouse_speed": 120, "session_duration": 12}
    response = client.post("/predict/single", json=payload)
    assert response.status_code in (200, 503)
    if response.status_code == 200:
        data = response.get_json()
        assert "itsScore" in data
        assert "its_score" in data
        assert "model_used" in data


def test_enforce_primary_without_fallback_returns_503():
    client = app.test_client()
    manager = ml_model_server.SUPERVISED_MODELS
    policy = manager.policy
    original = {
        "primary_model": policy.primary_model,
        "fallback_model": policy.fallback_model,
        "enforce_primary": policy.enforce_primary,
        "allow_fallback": policy.allow_fallback,
        "catboost_ready": manager.catboost_ready,
        "catboost_loaded": manager.catboost_loaded,
        "rf_loaded": manager.rf_loaded,
    }
    try:
        policy.primary_model = "catboost"
        policy.fallback_model = "rf"
        policy.enforce_primary = True
        policy.allow_fallback = False
        manager.catboost_ready = False
        manager.catboost_loaded = False
        manager.rf_loaded = True
        response = client.post("/predict/single", json={"typing_speed": 35})
        assert response.status_code == 503
    finally:
        policy.primary_model = original["primary_model"]
        policy.fallback_model = original["fallback_model"]
        policy.enforce_primary = original["enforce_primary"]
        policy.allow_fallback = original["allow_fallback"]
        manager.catboost_ready = original["catboost_ready"]
        manager.catboost_loaded = original["catboost_loaded"]
        manager.rf_loaded = original["rf_loaded"]
