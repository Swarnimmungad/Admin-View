import sys
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from calibration import ScoreCalibrator


def test_calibration_output_in_range():
    calibrator = ScoreCalibrator("rf")
    score = calibrator.calibrate(0.9)
    assert 0.0 <= score <= 1.0


def test_calibration_monotonic_for_default_platt():
    calibrator = ScoreCalibrator("rf")
    low = calibrator.calibrate(0.1)
    high = calibrator.calibrate(0.8)
    assert high > low
