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

## Explainability Output

The response can include `top_risk_factors`:
- feature name
- feature group
- contribution magnitude

No raw sensitive content is returned.

## Training

Current RF training script: `train_rf_model.py`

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

## Tests

```bash
cd backend/ml_model_server
pytest tests -q
```

