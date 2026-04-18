from __future__ import annotations

from flask import Blueprint, jsonify, request

from behavioral_dna import build_dna_profile, match_dna, status, update_dna_profile


dna_bp = Blueprint("dna", __name__, url_prefix="/dna")


@dna_bp.post("/match")
def match_dna_route():
    payload = request.get_json(silent=True) or {}
    employee_id = str(payload.get("employeeId") or "").strip()
    if not employee_id:
        return jsonify({"error": "employeeId is required"}), 400
    return jsonify(match_dna(employee_id, payload.get("dnav") or {}))


@dna_bp.post("/build")
def build_dna_route():
    payload = request.get_json(silent=True) or {}
    employee_id = str(payload.get("employeeId") or "").strip()
    if not employee_id:
        return jsonify({"error": "employeeId is required"}), 400
    return jsonify(build_dna_profile(employee_id, list(payload.get("vectors") or [])))


@dna_bp.post("/update")
def update_dna_route():
    payload = request.get_json(silent=True) or {}
    employee_id = str(payload.get("employeeId") or "").strip()
    if not employee_id:
        return jsonify({"error": "employeeId is required"}), 400
    return jsonify(update_dna_profile(employee_id, payload.get("dnav") or {}))


@dna_bp.get("/status/<employee_id>")
def status_route(employee_id: str):
    return jsonify(status(employee_id))
