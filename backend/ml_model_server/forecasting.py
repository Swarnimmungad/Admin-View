from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List


def _parse_points(historical_scores: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    points: List[Dict[str, Any]] = []
    for item in historical_scores or []:
        try:
            timestamp = datetime.fromisoformat(str(item.get("timestamp")).replace("Z", "+00:00"))
            score = max(0.0, min(1.0, float(item.get("itsScore", item.get("its_score", item.get("score", 0.0))) or 0.0)))
            points.append({"timestamp": timestamp, "score": score})
        except Exception:
            continue
    points.sort(key=lambda entry: entry["timestamp"])
    return points


def forecast_employee(employee_id: str, historical_scores: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    points = _parse_points(historical_scores)
    now = datetime.now(timezone.utc)
    if not points:
        forecast = []
        for hour in range(1, 49):
            ts = now + timedelta(hours=hour)
            forecast.append({
                "timestamp": ts.isoformat(),
                "predictedScore": 0.0,
                "confidenceLow": 0.0,
                "confidenceHigh": 0.08,
                "hoursAhead": hour,
            })
        return {
            "employeeId": employee_id,
            "forecast": forecast,
            "trendDirection": "STABLE",
            "peakPredictedScore": 0.0,
            "peakPredictedAt": forecast[-1]["timestamp"],
            "willBreachThreshold": False,
            "estimatedBreachAt": None,
        }

    last_score = points[-1]["score"]
    recent = points[-12:] if len(points) >= 12 else points
    slope = 0.0
    if len(recent) >= 2:
        delta = recent[-1]["score"] - recent[0]["score"]
        slope = delta / max(1, len(recent) - 1)
    volatility = sum(abs(recent[i]["score"] - recent[i - 1]["score"]) for i in range(1, len(recent))) / max(1, len(recent) - 1)
    confidence_margin = max(0.04, min(0.12, 0.08 + (volatility * 0.5)))

    forecast = []
    running = last_score
    for hour in range(1, 49):
        drift = slope * min(hour, 12)
        mean_reversion = (last_score - 0.35) * 0.015 * hour
        running = max(0.0, min(1.0, last_score + drift - mean_reversion))
        ts = now + timedelta(hours=hour)
        forecast.append({
            "timestamp": ts.isoformat(),
            "predictedScore": round(running, 4),
            "confidenceLow": round(max(0.0, running - confidence_margin), 4),
            "confidenceHigh": round(min(1.0, running + confidence_margin), 4),
            "hoursAhead": hour,
        })

    first_mean = sum(item["predictedScore"] for item in forecast[:24]) / 24
    second_mean = sum(item["predictedScore"] for item in forecast[24:]) / 24
    if second_mean > first_mean + 0.05:
        trend = "RISING"
    elif second_mean < first_mean - 0.05:
        trend = "FALLING"
    else:
        trend = "STABLE"

    peak = max(forecast, key=lambda item: item["predictedScore"])
    breach = next((item for item in forecast if item["predictedScore"] > 0.70), None)
    return {
        "employeeId": employee_id,
        "forecast": forecast,
        "trendDirection": trend,
        "peakPredictedScore": round(float(peak["predictedScore"]), 4),
        "peakPredictedAt": peak["timestamp"],
        "willBreachThreshold": breach is not None,
        "estimatedBreachAt": breach["timestamp"] if breach else None,
    }


def forecast_all_employees(employee_data: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    results = []
    for item in employee_data or []:
        employee_id = str(item.get("employeeId") or "").strip()
        if not employee_id:
            continue
        result = forecast_employee(employee_id, item.get("historicalScores") or [])
        result["employeeName"] = item.get("employeeName")
        result["currentScore"] = float(item.get("currentScore", item.get("currentItsScore", 0.0)) or 0.0)
        results.append(result)
    results.sort(key=lambda row: row.get("peakPredictedScore", 0.0), reverse=True)
    return results
