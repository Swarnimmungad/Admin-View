from collections import defaultdict, deque
from datetime import datetime, timedelta
from statistics import median
from typing import Dict, Iterable, Tuple


def _mad(values):
    if not values:
        return 0.0
    med = median(values)
    deviations = [abs(v - med) for v in values]
    return median(deviations)


class BaselineTracker:
    def __init__(self, max_points=5000, windows_days=(7, 14, 30)):
        self.max_points = int(max_points)
        self.windows_days = windows_days
        self.employee_history = defaultdict(lambda: defaultdict(lambda: deque(maxlen=self.max_points)))
        self.peer_history = defaultdict(lambda: defaultdict(lambda: deque(maxlen=self.max_points)))

    def _prune(self, bucket, window_days):
        threshold = datetime.utcnow() - timedelta(days=window_days)
        while bucket and bucket[0][0] < threshold:
            bucket.popleft()

    def _robust_z(self, values: Iterable[float], current: float) -> float:
        values = list(values)
        if len(values) < 8:
            return 0.0
        med = median(values)
        mad = _mad(values)
        if mad <= 1e-8:
            return 0.0
        return abs((current - med) / (1.4826 * mad))

    def update_and_score(
        self,
        employee_id: str,
        peer_key: str,
        features: Dict[str, float],
        tracked_features: Tuple[str, ...],
    ):
        now = datetime.utcnow()
        z_scores = []
        peer_z_scores = []
        detail = {"employee": {}, "peer": {}}

        for feature in tracked_features:
            value = float(features.get(feature, 0.0))
            emp_bucket = self.employee_history[employee_id][feature]
            peer_bucket = self.peer_history[peer_key][feature]

            emp_bucket.append((now, value))
            peer_bucket.append((now, value))

            per_window_emp = []
            per_window_peer = []
            for days in self.windows_days:
                self._prune(emp_bucket, days)
                self._prune(peer_bucket, days)
                emp_values = [v for _, v in emp_bucket]
                peer_values = [v for _, v in peer_bucket]
                per_window_emp.append(self._robust_z(emp_values, value))
                per_window_peer.append(self._robust_z(peer_values, value))

            emp_z = max(per_window_emp) if per_window_emp else 0.0
            peer_z = max(per_window_peer) if per_window_peer else 0.0
            z_scores.append(emp_z)
            peer_z_scores.append(peer_z)
            detail["employee"][feature] = round(emp_z, 3)
            detail["peer"][feature] = round(peer_z, 3)

        employee_deviation = min(1.0, (max(z_scores) if z_scores else 0.0) / 6.0)
        peer_deviation = min(1.0, (max(peer_z_scores) if peer_z_scores else 0.0) / 6.0)
        combined = round((employee_deviation * 0.65) + (peer_deviation * 0.35), 4)
        return combined, detail
