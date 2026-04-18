from __future__ import annotations

from flask import Blueprint, jsonify, request

from forecasting import forecast_all_employees, forecast_employee


forecast_bp = Blueprint("forecast", __name__, url_prefix="/forecast")


@forecast_bp.post("/employee")
def forecast_employee_route():
    payload = request.get_json(silent=True) or {}
    employee_id = str(payload.get("employeeId") or "").strip()
    if not employee_id:
        return jsonify({"error": "employeeId is required"}), 400
    return jsonify(forecast_employee(employee_id, payload.get("historicalScores") or []))


@forecast_bp.post("/all-employees")
def forecast_all_route():
    payload = request.get_json(silent=True) or {}
    return jsonify(forecast_all_employees(payload.get("employeeData") or []))
