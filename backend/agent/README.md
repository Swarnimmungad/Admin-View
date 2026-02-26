# Windows MVP Agent (Scaffold)

Run:

```powershell
$env:EMPLOYEE_API_BASE='http://localhost:5000/api'
$env:EMPLOYEE_TOKEN='<employee-jwt>'
$env:DEVICE_ID='win-agent-01'
python backend/agent/windows_mvp_agent.py
```

Current behavior:
- Polls `GET /api/consent/status` every 60s.
- Stops sending telemetry when consent is revoked.
- Sends sanitized telemetry to `POST /api/agent/telemetry`.
- No raw clipboard content or full file paths are sent by default.

Planned native hooks (TODO):
- Win32 clipboard listener (`WM_CLIPBOARDUPDATE`)
- Active window polling (`pywin32`)
- Filesystem monitoring for Desktop/Downloads/Documents
