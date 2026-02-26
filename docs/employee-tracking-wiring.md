# Employee Tracking + Agent Telemetry Validation

## Required services
- Employee API: `http://localhost:5000`
- Admin API: `http://localhost:5001`
- ML service: `http://localhost:8000`

## Postman checks
1. `GET http://localhost:5000/health`
2. `GET http://localhost:5000/api/consent/status?deviceId=<deviceId>` with employee JWT
3. `POST http://localhost:5000/api/tracking/submit` with one of:
   - `docs/postman/tracking-minimal-activity.json`
   - `docs/postman/tracking-normal-activity.json`
   - `docs/postman/tracking-suspicious-activity.json`
4. `POST http://localhost:5000/api/agent/telemetry` with employee JWT and payload:

```json
{
  "deviceId": "win-agent-01",
  "sessionId": "session_EMP-2025-001_123456",
  "events": [
    {
      "eventType": "clipboard_update",
      "timestamp": "2026-02-26T12:00:00.000Z",
      "source": "desktop-agent",
      "payload": {
        "clipboard": {
          "text": "token=abc123"
        }
      }
    }
  ]
}
```

Expected: backend sanitizes clipboard text to metadata and publishes to topic `employee.security.events`.

5. `GET http://localhost:5000/api/monitoring/status` with employee JWT:
   - Returns `{ session_active, consent, tracking_active }`.

6. `GET http://localhost:5000/api/security/decryption-key` with employee JWT:
   - Returns temporary `session_key` only if consent + active session + fresh heartbeat are valid.
   - Returns `403 MONITORING_INACTIVE` otherwise.

## EmployeeVisibleParameter gating behavior
- Employee frontend fetches `GET /api/employee/visible-parameters`.
- Tracker captures/sends only keys returned as enabled.
- Dashboard renders only enabled items.

## Privacy guarantees
- No raw keystrokes are captured.
- Clipboard content is not persisted by default; only metadata/hashes are sent.
- In-app file events are metadata-only.
- Agent payload is sanitized server-side before storage.
- Protected file paths are hashed (`path_hash`) and terminal events are metadata-only.
