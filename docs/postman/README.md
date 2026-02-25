# Postman Validation

Use these endpoints for end-to-end validation (employee token required for protected routes):

1. `GET http://localhost:5000/health`
2. `POST http://localhost:5000/api/tracking/session/start`
3. `POST http://localhost:5000/api/tracking/submit`
4. `GET http://localhost:8000/health`
5. `POST http://localhost:8000/predict`

## Headers

- `Authorization: Bearer <employee-jwt>`
- `X-Device-Id: <device-id>`
- `Content-Type: application/json`

## Sample bodies

- `docs/postman/minimal-activity.json` → expected low `its_score` band
- `docs/postman/normal-activity.json` → expected medium band
- `docs/postman/suspicious-activity.json` → expected elevated risk with terminal signals

## What to verify

- `/api/tracking/submit` returns `success: true`, `itsScore`, and `riskLevel`
- Mongo receives tracking records even when Kafka is temporarily unavailable
- Admin dashboard updates from persisted backend data
