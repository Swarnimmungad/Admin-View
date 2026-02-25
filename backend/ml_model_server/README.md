# Admin View ML Model Server

This service provides insider-threat scoring for Admin View and keeps backward compatibility with the current API contracts.

## Schema Versioning

- Feature schema source of truth: `features/feature_schema_v1.json`
- The schema defines:
  - strict ordered feature list
  - type/default/min/max per feature
  - feature group tags
- Inference always maps payloads through this schema and returns:
  - `feature_schema_version` (optional)
  - `missing_features` (optional)

## Inference Mapping

Incoming payload can be either:
- a flat feature dictionary (already model features), or
- nested tracking payload (`keystrokeDynamics`, `mouseMovement`, etc.)

The server:
1. extracts known fields,
2. fills missing values with schema defaults,
3. clamps values to schema ranges,
4. ignores unknown keys (logged),
5. builds a DataFrame using the exact schema order.

## Calibrated Scoring

- Base supervised model: Random Forest (`insider_threat_rf_model.pkl`)
- Calibration layer:
  - preferred: `artifacts/rf_calibrator.pkl` (if present)
  - fallback: Platt params in `artifacts/calibration_params_v1.json`
- Response includes:
  - `rf_raw_score`
  - `rf_calibrated_score`
- `itsScore` uses the calibrated value.

## Multi-Model Supervised Layer (Phase 3)

- Primary model: CatBoost (if artifact exists and CatBoost runtime is installed)
- Fallback model: Random Forest
- Active model is reported as `supervised_model`.
- RF remains available for rollback.
- Explainability output: `top_risk_factors` (safe feature names + contribution magnitudes).

### Model Selection Policy (Env)

- `MODEL_PRIMARY=catboost` (default)
- `MODEL_FALLBACK=rf` (default)
- `MODEL_ENFORCE_PRIMARY=true` (default)
- `MODEL_ALLOW_FALLBACK=true` (default)

Behavior:
- If primary is ready, it is always used.
- If primary fails on startup/request and fallback is allowed, fallback is used.
- If `MODEL_ENFORCE_PRIMARY=true` and `MODEL_ALLOW_FALLBACK=false`, service fails fast at startup when primary is unavailable, and scoring returns `503` when primary fails per-request.

## UEBA + Anomaly + Ensemble (Phase 4)

- Baseline deviation:
  - per-employee rolling baseline
  - peer baseline (`department:role`, fallback `global:employee`)
  - robust z-score with MAD across 7/14/30-day windows
- Anomaly model: IsolationForest (artifact: `artifacts/isolation_forest.pkl`)
- Ensemble:
  - `final = sigmoid(w1*supervised + w2*anomaly + w3*rules + w4*baseline_dev)`
  - weights loaded from `config/scoring_weights.json`
- Optional response breakdown:
  - `components: { supervised, anomaly, baseline, rules }`
- Guardrail:
  - if no suspicious triggers and low baseline deviation, score is capped to low-risk band.

## Explainability Output

The response can include `top_risk_factors`:
- feature name
- feature group
- contribution magnitude

No raw sensitive content is returned.

## MLOps/Observability (Phase 5)

- Manifest registry: `artifacts/manifest.json`
  - contains created timestamp, schema version, artifact checksums.
- Drift hooks:
  - feature distribution snapshots are logged every N records.
- Endpoints:
  - `GET /health`
  - `GET /metrics` (request counters, missing-feature rate, score histogram, fallback count)
- Structured JSON logs emitted for:
  - schema mismatch/unknown features
  - score computation
  - fallback usage

`/health` now includes model readiness details:
- `catboost_loaded`
- `rf_loaded`
- `primary_model`
- `fallback_model`
- `enforce_primary`
- `allow_fallback`
- `degraded`

## Training

Current RF training script: `train_rf_model.py`
Advanced training script (RF + CatBoost + IsolationForest + metrics): `train_advanced_models.py`

To train/update RF model:

```bash
cd backend/ml_model_server
python train_rf_model.py
```

To run the service:

```bash
cd backend/ml_model_server
python ml_model_server.py
```

To run advanced model training:

```bash
cd backend/ml_model_server
python train_advanced_models.py
```

## Tests

```bash
cd backend/ml_model_server
pytest tests -q
```
