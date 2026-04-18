from __future__ import annotations

from flask import Blueprint, jsonify, request

from isolation_forest_model import score_session, status, train_isolation_forest


isolation_forest_bp = Blueprint("isolation_forest", __name__, url_prefix="/isolation")


@isolation_forest_bp.post("/score")
def score_route():
    payload = request.get_json(silent=True) or {}
    feature_vector = payload.get("featureVector") or payload.get("features")
    if not isinstance(feature_vector, list):
        return jsonify({"error": "featureVector must be a 20-feature list"}), 400
    return jsonify(score_session(feature_vector))


@isolation_forest_bp.post("/train")
def train_route():
    payload = request.get_json(silent=True) or {}
    session_vectors = payload.get("sessionVectors") or payload.get("vectors") or []
    return jsonify(train_isolation_forest(session_vectors))


@isolation_forest_bp.get("/status")
def status_route():
    return jsonify(status())
