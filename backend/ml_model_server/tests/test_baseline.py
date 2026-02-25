import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from baseline import BaselineTracker


def test_baseline_tracker_outputs_bounded_score():
    tracker = BaselineTracker(max_points=300, windows_days=(7, 14, 30))
    features = ("typing_speed", "mouse_speed", "session_duration")

    for idx in range(30):
        score, _ = tracker.update_and_score(
            employee_id="EMP-1",
            peer_key="Engineering:employee",
            features={"typing_speed": 60 + idx * 0.2, "mouse_speed": 280 + idx, "session_duration": 90},
            tracked_features=features,
        )

    assert 0.0 <= score <= 1.0


def test_baseline_score_increases_for_outlier():
    tracker = BaselineTracker(max_points=300, windows_days=(7, 14, 30))
    features = ("typing_speed", "mouse_speed")

    for _ in range(40):
        tracker.update_and_score(
            employee_id="EMP-2",
            peer_key="Engineering:employee",
            features={"typing_speed": 62, "mouse_speed": 300},
            tracked_features=features,
        )

    normal_score, _ = tracker.update_and_score(
        employee_id="EMP-2",
        peer_key="Engineering:employee",
        features={"typing_speed": 61, "mouse_speed": 305},
        tracked_features=features,
    )
    outlier_score, _ = tracker.update_and_score(
        employee_id="EMP-2",
        peer_key="Engineering:employee",
        features={"typing_speed": 150, "mouse_speed": 900},
        tracked_features=features,
    )
    assert outlier_score >= normal_score
