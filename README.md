# AdminView Insider-Risk Platform

This repository contains:

- `backend`: Employee backend (agent ingestion, tracking, event creation).
- `frontend`: Employee UI.
- `admin/backend`: Admin APIs (cases, evidence, config, monitoring).
- `admin/frontend`: Admin UI.

## Privacy-First Defaults

- No face recognition or biometric identification.
- No continuous screenshots; evidence is event-triggered only.
- Redacted thumbnails only; OCR stores keyword matches only.
- Human-in-the-loop for sensitive actions.
- Immutable audit logs with hash chaining.
- Consent gate required before employee app access.

## Local Setup

1. Start MongoDB (local or container).
2. Start Kafka (already in your docker compose).
3. Install dependencies and start servers:

```bash
cd backend
npm install
npm run dev
```

```bash
cd admin/backend
npm install
npm run dev
```

```bash
cd admin/frontend
npm install
npm run dev
```

## One Command (Kafka + Backends + Frontends)

From the repo root:

```bash
npm install
npm run start:all
```

## Configuration

Admin config endpoints:

- `GET /api/config`
- `PUT /api/config`

Config updates are broadcast to the employee backend over Kafka.

Docs:

- `admin/backend/docs/privacy-policy.md`
- `admin/backend/docs/config-reference.md`
- `admin/backend/docs/data-schema.md`
- `admin/backend/docs/admin-workflows.md`
- `admin/backend/config/example-config.json`
- `backend/config/example-config.json`

## Tests

Employee backend:

```bash
cd backend
npm test
```

Admin backend:

```bash
cd admin/backend
npm test
```
