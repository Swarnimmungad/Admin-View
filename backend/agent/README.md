# Desktop Security Agent (Windows MVP)

This agent adds a privacy-first desktop security layer:
- AES-256-GCM encryption for files in protected directories
- Session key locking/unlocking based on `/api/monitoring/status`
- Metadata-only terminal/process/critical activity telemetry
- Consent-aware lockdown when monitoring is inactive

## Run

```powershell
$env:EMPLOYEE_API_BASE='http://localhost:5000/api'
$env:DEVICE_ID='win-agent-01'
python backend/agent/windows_mvp_agent.py
```

Use either auth mode:

1) Direct token mode:
```powershell
$env:EMPLOYEE_TOKEN='<employee-jwt>'
```

2) Auto-login mode (token fetched automatically by agent):
```powershell
$env:EMPLOYEE_EMAIL='employee@example.com'
$env:EMPLOYEE_PASSWORD='your-password'
```

## Config

See `backend/agent/security_config.json`:
- `protected_paths`
- `encryption_algorithm` (`AES-256-GCM`)
- `auto_encrypt_new_files`
- `lock_on_monitoring_inactive`

## Privacy + Security

- No raw keystroke logging
- No terminal command capture
- No raw file content upload
- File paths are hashed before telemetry
- Session decryption keys are memory-only on agent side

## TODO hooks for full OS integration

- Win32 clipboard listener (`WM_CLIPBOARDUPDATE`)
- System process watcher (`psutil`/ETW)
- Filesystem watcher for Desktop/Downloads/Documents

## Auto token handoff from web login/register

When the agent is running, it exposes local bootstrap endpoint:
- `POST http://127.0.0.1:47821/bootstrap` with `{ "token": "<employee-jwt>" }`

Employee web app now calls this automatically after successful login/register.
