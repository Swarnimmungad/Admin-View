# Agent Postman Examples

## 1) Bootstrap agent token
`POST http://localhost:5000/api/agent/bootstrap`

Headers:
- `Authorization: Bearer <employee_jwt>`
- `Content-Type: application/json`
- `X-Device-Id: win-agent-01`

Body:
```json
{
  "deviceId": "win-agent-01"
}
```

## 2) Refresh token
`POST http://localhost:5000/api/agent/refresh`

Body:
```json
{
  "agent_refresh_token": "<refresh_token>"
}
```

## 3) Agent policy
`GET http://localhost:5000/api/agent/policy`

Headers:
- `Authorization: Bearer <agent_token>`
- `X-Device-Id: win-agent-01`

## 4) Agent telemetry
`POST http://localhost:5000/api/agent/telemetry`

Headers:
- `Authorization: Bearer <agent_token>`
- `Content-Type: application/json`
- `X-Device-Id: win-agent-01`

Body:
```json
{
  "sessionId": "sess_123",
  "deviceId": "win-agent-01",
  "capabilities": {
    "process_monitoring": true,
    "camera_available": true
  },
  "aggregates": {
    "app_switches": 4,
    "terminal_opens": 1
  },
  "events": [
    {
      "eventType": "app_switch",
      "timestamp": "2026-02-26T09:00:00.000Z",
      "source": "desktop-agent",
      "payload": {
        "from": "chrome.exe",
        "to": "code.exe",
        "app_switch_count": 4,
        "risk_level": "low"
      }
    },
    {
      "eventType": "camera_risk",
      "timestamp": "2026-02-26T09:00:03.000Z",
      "source": "desktop-agent",
      "payload": {
        "face_count": 1,
        "phone_detected": false,
        "head_pose": { "yaw": 1.2, "pitch": -0.8, "roll": 0.0 },
        "eye_gaze_direction": "center",
        "risk_level": "low"
      }
    }
  ]
}
```
