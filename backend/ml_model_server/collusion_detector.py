from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from itertools import combinations
from uuid import uuid4
from typing import Any, Dict, List, Sequence, Tuple

import numpy as np
from flask import Blueprint, jsonify, request


collusion_blueprint = Blueprint("collusion", __name__)

LAG_SECONDS = [0, 30, 60, 90, 120]


def _to_datetime(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(float(value) / (1000.0 if float(value) > 10_000_000_000 else 1.0), tz=timezone.utc)
    text = str(value).strip()
    if not text:
        return None
    text = text.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _bucketize_scores(scores: Sequence[Any], bucket_seconds: int = 60) -> Tuple[np.ndarray, np.ndarray]:
    if not scores:
        return np.array([], dtype=np.float64), np.array([], dtype=np.float64)

    parsed: List[Tuple[float, float]] = []
    for item in scores:
        if isinstance(item, dict):
            ts = _to_datetime(item.get("timestamp") or item.get("ts"))
            value = item.get("itsScore", item.get("its_score", item.get("score", 0)))
        elif isinstance(item, (list, tuple)) and len(item) >= 2:
            ts = _to_datetime(item[0])
            value = item[1]
        else:
            continue
        if ts is None:
            continue
        parsed.append((ts.timestamp(), float(value or 0)))

    if not parsed:
        return np.array([], dtype=np.float64), np.array([], dtype=np.float64)

    parsed.sort(key=lambda item: item[0])
    start_ts = min(item[0] for item in parsed)
    end_ts = max(item[0] for item in parsed)
    start_bucket = np.floor(start_ts / bucket_seconds) * bucket_seconds
    end_bucket = np.floor(end_ts / bucket_seconds) * bucket_seconds
    buckets = np.arange(start_bucket, end_bucket + bucket_seconds, bucket_seconds, dtype=np.float64)

    bucket_values: Dict[float, List[float]] = {}
    for ts, value in parsed:
        bucket = np.floor(ts / bucket_seconds) * bucket_seconds
        bucket_values.setdefault(bucket, []).append(value)

    series = np.array(
        [float(np.mean(bucket_values.get(bucket, [0.0]))) for bucket in buckets],
        dtype=np.float64,
    )
    return buckets, series


def _align_series(
    first: Tuple[np.ndarray, np.ndarray],
    second: Tuple[np.ndarray, np.ndarray],
    bucket_seconds: int,
) -> Tuple[np.ndarray, np.ndarray]:
    buckets_a, values_a = first
    buckets_b, values_b = second
    if buckets_a.size == 0 or buckets_b.size == 0:
        return np.array([], dtype=np.float64), np.array([], dtype=np.float64)

    start_bucket = min(float(buckets_a[0]), float(buckets_b[0]))
    end_bucket = max(float(buckets_a[-1]), float(buckets_b[-1]))
    common_buckets = np.arange(start_bucket, end_bucket + bucket_seconds, bucket_seconds, dtype=np.float64)

    map_a = {float(bucket): values_a[idx] for idx, bucket in enumerate(buckets_a)}
    map_b = {float(bucket): values_b[idx] for idx, bucket in enumerate(buckets_b)}

    aligned_a = np.array([float(map_a.get(float(bucket), 0.0)) for bucket in common_buckets], dtype=np.float64)
    aligned_b = np.array([float(map_b.get(float(bucket), 0.0)) for bucket in common_buckets], dtype=np.float64)
    return aligned_a, aligned_b


def _safe_corrcoef(series_a: np.ndarray, series_b: np.ndarray) -> float:
    if series_a.size < 2 or series_b.size < 2:
        return 0.0
    if float(np.std(series_a)) == 0.0 or float(np.std(series_b)) == 0.0:
        return 0.0
    return float(np.corrcoef(series_a, series_b)[0, 1])


def compute_temporal_correlation(scores_a: Sequence[Any], scores_b: Sequence[Any]) -> Dict[str, Any]:
    aligned_minute = _align_series(_bucketize_scores(scores_a, 60), _bucketize_scores(scores_b, 60), 60)
    pearson_r = _safe_corrcoef(aligned_minute[0], aligned_minute[1])

    aligned_half_minute = _align_series(_bucketize_scores(scores_a, 30), _bucketize_scores(scores_b, 30), 30)
    max_lagged_r = pearson_r
    best_lag_seconds = 0

    series_a, series_b = aligned_half_minute
    if series_a.size >= 2 and series_b.size >= 2:
        for lag_seconds in LAG_SECONDS:
            lag_buckets = lag_seconds // 30
            if lag_buckets <= 0:
                candidate_a = series_a
                candidate_b = series_b
            else:
                candidate_a = series_a[:-lag_buckets] if lag_buckets < series_a.size else np.array([], dtype=np.float64)
                candidate_b = series_b[lag_buckets:] if lag_buckets < series_b.size else np.array([], dtype=np.float64)
            if candidate_a.size < 2 or candidate_b.size < 2:
                continue
            lagged_r = _safe_corrcoef(candidate_a, candidate_b)
            if lagged_r > max_lagged_r:
                max_lagged_r = lagged_r
                best_lag_seconds = lag_seconds

    return {
        "pearsonR": round(float(pearson_r), 4),
        "maxLaggedR": round(float(max_lagged_r), 4),
        "bestLagSeconds": int(best_lag_seconds),
        "isSignificant": bool(max_lagged_r >= 0.65),
    }


def _latest_feature_snapshot(employee: Dict[str, Any]) -> Dict[str, Any]:
    recent_features = employee.get("recentFeatures") or []
    if recent_features:
        return dict(recent_features[-1])
    return {}


def _aggregate_features(employee: Dict[str, Any]) -> Dict[str, Any]:
    features = employee.get("recentFeatures") or []
    if not features:
        return {
            "clipboardCopyCount": 0,
            "usbInsertionEvents": 0,
            "applicationSwitchFreq": 0,
            "terminalOpenFlag": False,
            "keystrokesPerMinute": 0,
            "fileCopyCount": 0,
            "afterHoursFlag": False,
            "idleTimeRatio": 0.0,
            "lowActivity": True,
            "idleThenActive": False,
        }

    def collect_numeric(key: str) -> np.ndarray:
        return np.array([float((feature or {}).get(key, 0) or 0) for feature in features], dtype=np.float64)

    clipboard = collect_numeric("clipboardCopyCount")
    usb = collect_numeric("usbInsertionEvents")
    app_switch = collect_numeric("applicationSwitchFreq")
    keystrokes = collect_numeric("keystrokesPerMinute")
    file_copy = collect_numeric("fileCopyCount")
    idle = collect_numeric("idleTimeRatio")
    terminal = any(bool((feature or {}).get("terminalOpenFlag", False)) for feature in features)
    after_hours = any(bool((feature or {}).get("afterHoursFlag", False)) for feature in features)

    idle_then_active = False
    timestamps = [_to_datetime((feature or {}).get("timestamp")) for feature in features]
    for idx, ratio in enumerate(idle):
        if ratio <= 0.6:
            continue
        ts = timestamps[idx]
        if ts is None:
            continue
        for next_idx in range(idx + 1, len(features)):
            next_ts = timestamps[next_idx]
            if next_ts is None:
                continue
            if (next_ts - ts) > timedelta(seconds=60):
                break
            next_feature = features[next_idx] or {}
            if float(next_feature.get("idleTimeRatio", 0) or 0) < 0.3 and (
                float(next_feature.get("clipboardCopyCount", 0) or 0) > 0
                or float(next_feature.get("fileCopyCount", 0) or 0) > 0
                or float(next_feature.get("keystrokesPerMinute", 0) or 0) > 0
            ):
                idle_then_active = True
                break
        if idle_then_active:
            break

    low_activity = bool(float(np.max(clipboard + file_copy)) < 3.0)

    return {
        "clipboardCopyCount": int(np.sum(clipboard)),
        "usbInsertionEvents": int(np.sum(usb)),
        "applicationSwitchFreq": float(np.max(app_switch)) if app_switch.size else 0.0,
        "terminalOpenFlag": terminal,
        "keystrokesPerMinute": float(np.mean(keystrokes)) if keystrokes.size else 0.0,
        "fileCopyCount": int(np.sum(file_copy)),
        "afterHoursFlag": after_hours,
        "idleTimeRatio": float(np.max(idle)) if idle.size else 0.0,
        "lowActivity": low_activity,
        "idleThenActive": idle_then_active,
    }


def detect_collusion_patterns(
    employee_a: Dict[str, Any],
    employee_b: Dict[str, Any],
    correlation_result: Dict[str, Any],
) -> List[Dict[str, Any]]:
    features_a = _aggregate_features(employee_a)
    features_b = _aggregate_features(employee_b)
    patterns: List[Dict[str, Any]] = []
    combined_avg_score = (
        float(employee_a.get("currentItsScore", 0) or 0) + float(employee_b.get("currentItsScore", 0) or 0)
    ) / 2.0
    time_offset = int(abs(correlation_result.get("bestLagSeconds", 0) or 0))

    if (
        correlation_result.get("pearsonR", 0) >= 0.70
        and features_a["clipboardCopyCount"] > 10
        and features_b["clipboardCopyCount"] > 10
        and features_a["usbInsertionEvents"] > 0
        and features_b["usbInsertionEvents"] > 0
        and time_offset < 30
    ):
        patterns.append(
            {
                "patternName": "SYNCHRONIZED_EXFIL",
                "collusionScoreContribution": 0.85,
                "evidenceFields": [
                    "clipboardCopyCount",
                    "usbInsertionEvents",
                    "pearsonR",
                ],
            }
        )

    if (
        30 <= correlation_result.get("bestLagSeconds", 0) <= 120
        and correlation_result.get("maxLaggedR", 0) >= 0.65
    ):
        coverup_pairs = []
        if features_a["terminalOpenFlag"] and features_b["applicationSwitchFreq"] > 30:
            coverup_pairs.append("terminalOpenFlag")
            coverup_pairs.append("applicationSwitchFreq")
        if features_b["terminalOpenFlag"] and features_a["applicationSwitchFreq"] > 30:
            coverup_pairs.append("terminalOpenFlag")
            coverup_pairs.append("applicationSwitchFreq")
        if coverup_pairs:
            patterns.append(
                {
                    "patternName": "COVERUP_PAIR",
                    "collusionScoreContribution": 0.72,
                    "evidenceFields": sorted(set(coverup_pairs + ["maxLaggedR", "bestLagSeconds"])),
                }
            )

    if (
        features_a["afterHoursFlag"]
        and features_b["afterHoursFlag"]
        and correlation_result.get("pearsonR", 0) >= 0.60
        and combined_avg_score > 0.45
    ):
        patterns.append(
            {
                "patternName": "AFTER_HOURS_COORDINATION",
                "collusionScoreContribution": 0.68,
                "evidenceFields": ["afterHoursFlag", "pearsonR", "currentItsScore"],
            }
        )

    distraction_evidence = []
    if (
        features_a["applicationSwitchFreq"] > 30
        and features_a["lowActivity"]
        and features_b["clipboardCopyCount"] > 10
        and features_b["usbInsertionEvents"] > 0
        and correlation_result.get("pearsonR", 0) >= 0.55
    ):
        distraction_evidence = ["applicationSwitchFreq", "clipboardCopyCount", "usbInsertionEvents"]
    if (
        features_b["applicationSwitchFreq"] > 30
        and features_b["lowActivity"]
        and features_a["clipboardCopyCount"] > 10
        and features_a["usbInsertionEvents"] > 0
        and correlation_result.get("pearsonR", 0) >= 0.55
    ):
        distraction_evidence = ["applicationSwitchFreq", "clipboardCopyCount", "usbInsertionEvents"]
    if distraction_evidence:
        patterns.append(
            {
                "patternName": "DISTRACTION_COVER",
                "collusionScoreContribution": 0.78,
                "evidenceFields": distraction_evidence,
            }
        )

    if (
        features_a["idleTimeRatio"] > 0.6
        and features_b["idleTimeRatio"] > 0.6
        and features_a["idleThenActive"]
        and features_b["idleThenActive"]
        and correlation_result.get("maxLaggedR", 0) >= 0.70
    ):
        patterns.append(
            {
                "patternName": "IDLE_SYNC",
                "collusionScoreContribution": 0.65,
                "evidenceFields": ["idleTimeRatio", "maxLaggedR"],
            }
        )

    return patterns


def compute_edge(employee_a: Dict[str, Any], employee_b: Dict[str, Any]) -> Dict[str, Any] | None:
    correlation_result = compute_temporal_correlation(
        employee_a.get("recentItsScores") or [],
        employee_b.get("recentItsScores") or [],
    )
    patterns = detect_collusion_patterns(employee_a, employee_b, correlation_result)
    if not patterns and correlation_result.get("pearsonR", 0) < 0.65 and correlation_result.get("maxLaggedR", 0) < 0.65:
        return None

    collusion_score = max([pattern["collusionScoreContribution"] for pattern in patterns], default=max(0.0, float(correlation_result.get("maxLaggedR", 0))))
    evidence_fields = sorted(
        {
            field
            for pattern in patterns
            for field in pattern.get("evidenceFields", [])
        }
    )
    dominant = max(patterns, key=lambda item: item["collusionScoreContribution"], default=None)

    return {
        "employeeA": str(employee_a.get("employeeId", "")),
        "employeeB": str(employee_b.get("employeeId", "")),
        "correlationType": dominant["patternName"] if dominant else "TEMPORAL_ALIGNMENT",
        "correlationStrength": round(
            max(float(correlation_result.get("pearsonR", 0)), float(correlation_result.get("maxLaggedR", 0))),
            4,
        ),
        "collusionScore": round(float(collusion_score), 4),
        "patternFlags": [pattern["patternName"] for pattern in patterns],
        "timeOffsetSeconds": int(correlation_result.get("bestLagSeconds", 0)),
        "evidenceFields": evidence_fields,
        "correlation": correlation_result,
    }


class _UnionFind:
    def __init__(self, items: Sequence[str]) -> None:
        self.parent = {item: item for item in items}

    def find(self, item: str) -> str:
        if self.parent[item] != item:
            self.parent[item] = self.find(self.parent[item])
        return self.parent[item]

    def union(self, left: str, right: str) -> None:
        root_left = self.find(left)
        root_right = self.find(right)
        if root_left != root_right:
            self.parent[root_right] = root_left


def detect_collusion_groups(edges: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    active_edges = [edge for edge in edges if float(edge.get("collusionScore", 0) or 0) >= 0.60]
    if not active_edges:
        return []

    employees = sorted({edge["employeeA"] for edge in active_edges} | {edge["employeeB"] for edge in active_edges})
    union_find = _UnionFind(employees)
    for edge in active_edges:
        union_find.union(edge["employeeA"], edge["employeeB"])

    components: Dict[str, List[str]] = {}
    for employee_id in employees:
        root = union_find.find(employee_id)
        components.setdefault(root, []).append(employee_id)

    groups: List[Dict[str, Any]] = []
    for members in components.values():
        if len(members) < 2:
            continue
        member_set = set(members)
        group_edges = [
            edge
            for edge in active_edges
            if edge["employeeA"] in member_set and edge["employeeB"] in member_set
        ]
        if not group_edges:
            continue
        average_score = float(np.mean([float(edge.get("collusionScore", 0) or 0) for edge in group_edges]))
        pattern_counter = Counter(
            pattern
            for edge in group_edges
            for pattern in edge.get("patternFlags", [])
        )
        dominant_pattern = pattern_counter.most_common(1)[0][0] if pattern_counter else "TEMPORAL_ALIGNMENT"
        groups.append(
            {
                "groupId": str(uuid4()),
                "employeeIds": sorted(members),
                "groupCollusionScore": round(average_score, 4),
                "dominantPattern": dominant_pattern,
                "alertFired": False,
            }
        )

    return groups


@collusion_blueprint.route("/collusion/analyze", methods=["POST"])
def collusion_analyze() -> Any:
    payload = request.get_json(silent=True) or {}
    employees = payload.get("employees") or []
    window_minutes = int(payload.get("windowMinutes") or 5)

    nodes: List[Dict[str, Any]] = []
    for employee in employees:
        latest_features = _latest_feature_snapshot(employee)
        nodes.append(
            {
                "employeeId": str(employee.get("employeeId", "")),
                "employeeName": str(employee.get("employeeName") or employee.get("employeeId") or "Unknown"),
                "currentItsScore": float(employee.get("currentItsScore", 0) or 0),
                "sessionId": str(employee.get("sessionId", "")),
                "featuresSnapshot": {
                    "clipboardCopyCount": int(float(latest_features.get("clipboardCopyCount", 0) or 0)),
                    "usbInsertionEvents": int(float(latest_features.get("usbInsertionEvents", 0) or 0)),
                    "applicationSwitchFreq": float(latest_features.get("applicationSwitchFreq", 0) or 0),
                    "terminalOpenFlag": bool(latest_features.get("terminalOpenFlag", False)),
                    "keystrokesPerMinute": float(latest_features.get("keystrokesPerMinute", 0) or 0),
                    "fileCopyCount": int(float(latest_features.get("fileCopyCount", 0) or 0)),
                    "afterHoursFlag": bool(latest_features.get("afterHoursFlag", False)),
                    "idleTimeRatio": float(latest_features.get("idleTimeRatio", 0) or 0),
                },
            }
        )

    edges = []
    for employee_a, employee_b in combinations(employees, 2):
        edge = compute_edge(employee_a, employee_b)
        if edge is not None:
            edges.append(edge)

    groups = detect_collusion_groups(edges)

    graph = {
        "snapshotId": str(uuid4()),
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "windowMinutes": window_minutes,
        "nodes": nodes,
        "edges": edges,
        "collusionGroups": groups,
    }
    return jsonify(graph)


def register_collusion_routes(app) -> None:
    app.register_blueprint(collusion_blueprint)

