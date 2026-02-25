import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from ml_model_server import app


def test_predict_single_contains_its_score_and_model_used():
    client = app.test_client()
    payload = {"typing_speed": 40, "mouse_speed": 120, "session_duration": 12}
    response = client.post("/predict/single", json=payload)
    assert response.status_code in (200, 503)
    if response.status_code == 200:
        data = response.get_json()
        assert "itsScore" in data
        assert "model_used" in data
