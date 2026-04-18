# Admin View

Privacy-first Insider Threat Detection platform with separate employee and admin applications.

## Architecture

- `backend` - Employee API (tracking ingestion, sessions, consent, Kafka producer/consumer, ML request bridge)
- `frontend` - Employee React app (consent gate, live monitoring dashboard)
- `admin/backend` - Admin API (cases, analytics, evidence metadata, automation handlers)
- `admin/frontend` - Admin React app (risk dashboards, employee profiles, cases)
- `backend/ml_model_server` - Python Random Forest scoring service
- `docker-compose.yml` - Kafka runtime for local development

## Local Development

### One command (all apps + Kafka)

```bash
npm run start:all
```

### Individual services

```bash
# Employee API
npm --prefix backend run dev

# Employee UI
npm --prefix frontend run dev

# Admin API
npm --prefix admin/backend run dev

# Admin UI
npm --prefix admin/frontend run dev

# ML model server
npm run ml:dev

# Kafka only
docker compose up -d
```

## Desktop Agent Setup

```powershell
pip install -r backend/agent/requirements.txt
python backend/agent/windows_mvp_agent.py
```

Desktop agent webcam analysis now includes local MediaPipe Face Mesh for:

- phone-like object signal support
- head pitch / head-down posture detection
- eye gaze down detection

This runs locally on the employee machine and does not consume Gemini quota.

## Postman Quick Checks

Use `docs/postman/*.json` as request bodies:

1. `GET http://localhost:5000/health`
2. `POST http://localhost:5000/api/tracking/session/start`
3. `POST http://localhost:5000/api/tracking/submit`
4. `GET http://localhost:8000/health`
5. `POST http://localhost:8000/predict`

Protected endpoints require:

- `Authorization: Bearer <employee-jwt>`
- `X-Device-Id: <device-id>`
- `Content-Type: application/json`

## Environment Variables (names only)

### `backend/.env`

- `PORT`
- `MONGODB_URI`
- `JWT_SECRET`
- `JWT_EXPIRE`
- `BCRYPT_ROUNDS`
- `SESSION_SECRET`
- `SESSION_TIMEOUT`
- `ML_MODEL_ENDPOINT`
- `ML_TRANSPORT`
- `ML_MODEL_BASE_URL`
- `ML_RESPONSE_ITS_SCORE_FIELD`
- `ML_RESPONSE_RISK_LEVEL_FIELD`
- `ML_RESPONSE_CONFIDENCE_FIELD`
- `ML_RESPONSE_RISK_FACTORS_FIELD`
- `ML_RESPONSE_MODEL_VERSION_FIELD`
- `ML_EXPECTED_MODEL_VERSION`
- `KAFKA_BROKERS`
- `KAFKA_CLIENT_ID`
- `KAFKA_GROUP_ID`
- `KAFKA_REQUEST_TOPIC`
- `KAFKA_RESPONSE_TOPIC`
- `KAFKA_RESPONSE_TIMEOUT_MS`
- `KAFKA_REQUEST_RETRIES`
- `KAFKA_RETRY_BASE_MS`
- `KAFKA_DLQ_TOPIC`
- `KAFKAJS_NO_PARTITIONER_WARNING`
- `ADMIN_KAFKA_BROKERS`
- `ADMIN_KAFKA_TOPIC`
- `ADMIN_KAFKA_CLIENT_ID`
- `ADMIN_KAFKA_CONFIG_TOPIC`
- `EMPLOYEE_FRONTEND_URL`
- `ADMIN_FRONTEND_URL`
- `FRONTEND_URL`
- `CORS_ALLOWED_ORIGINS`

### `admin/backend/.env`

- `NODE_ENV`
- `ADMIN_PORT`
- `ADMIN_MONGODB_URI`
- `EMPLOYEE_MONGODB_URI`
- `JWT_SECRET`
- `ADMIN_JWT_SECRET`
- `BCRYPT_ROUNDS`
- `SESSION_TIMEOUT`
- `KAFKA_BROKERS`
- `ADMIN_KAFKA_TOPIC`
- `ADMIN_KAFKA_GROUP_ID`
- `ADMIN_KAFKA_CONFIG_TOPIC`
- `ADMIN_FRONTEND_URL`
- `EMPLOYEE_FRONTEND_URL`
- `CORS_ALLOWED_ORIGINS`
- `INNGEST_APP_ID`
- `ENABLE_INNGEST_AUTOMATION`
- `AUTOMATION_RISK_THRESHOLD`
- `GEMINI_API_KEY`
- `GEMINI_MODEL`
- `ENABLE_GEMINI_SUMMARY`

### `frontend/.env`

- `VITE_EMPLOYEE_API_URL`
- `VITE_ADMIN_PORTAL_URL`
- `VITE_MAIN_WEBSITE_URL`
- `VITE_BLOCK_TERMINAL_ON_DETECT`

### `admin/frontend/.env`

- `VITE_ADMIN_API_URL`
- `VITE_MAIN_WEBSITE_URL`
- `VITE_ADMIN_REALTIME_POLL_MS`
- `NEXT_PUBLIC_MAIN_WEBSITE_URL`

### `backend/ml_model_server/.env`

- `KAFKA_BROKERS`
- `KAFKA_REQUEST_TOPIC`
- `KAFKA_RESPONSE_TOPIC`
- `KAFKA_CONSUMER_GROUP_ID`
- `ML_MODEL_VERSION`
- `ML_DEBUG`

## Privacy + retention notes

- Raw captures must not be committed to git and are ignored by `.gitignore`.
- `uploads/**`, `backend/uploads/**`, and `admin/backend/uploads/**` are ignored.
- Keep only placeholder `.gitkeep` files for empty folder preservation.
- Use retention jobs in backend/admin backend for artifact cleanup.
- Keyboard tracking stores counts/rates only (no raw key values).
- Clipboard tracking stores event counts only (no clipboard content).

## Security baseline

- Never commit `.env` files, keys, certificates, tokens, or DB dumps.
- Rotate credentials immediately if a secret is ever exposed.
