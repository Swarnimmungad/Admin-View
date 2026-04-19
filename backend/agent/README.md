# Desktop Security Agent (Windows MVP)

Privacy-first desktop telemetry agent for Admin View.

## What it does
- Uses short-lived `agent_token` from `POST /api/agent/bootstrap` (no credentials in agent).
- Exposes local control server on `http://127.0.0.1:17777`:
  - `POST /start`
  - `POST /stop`
  - `GET /status`
- Tracks metadata signals only:
  - process start/stop
  - app switching
  - terminal detections
  - sanitized terminal command previews for command-line launches
  - protected file encryption events
  - consent-based camera risk metadata (face count, phone heuristic, head pose, gaze direction)
- Sends batches to `POST /api/agent/telemetry`.

## Start
```powershell
pip install -r backend/agent/requirements.txt
$env:EMPLOYEE_API_BASE='http://localhost:5000/api'
$env:DEVICE_ID='win-agent-01'
python backend/agent/windows_mvp_agent.py
```

Agent starts in `waiting_for_token` mode until web app calls local `/start`.

### MediaPipe head pose setup

The desktop agent now runs local MediaPipe Face Mesh on the same webcam frame used for
camera risk monitoring. This adds:

- head pitch / head-down posture detection
- eyes-looking-down detection
- sustained head-down timing

If `mediapipe` is unavailable, the agent falls back to safe neutral posture values and
continues running without crashing.

## Web bootstrap flow
1. Employee logs in and accepts consent.
2. Frontend calls `POST /api/agent/bootstrap` with employee JWT.
3. Frontend calls local `POST http://127.0.0.1:17777/start` with returned `agent_token`.
4. Agent begins telemetry.

## Local control API
### `POST /start`
```json
{
  "agent_token": "<short-lived token>",
  "agent_refresh_token": "<optional>",
  "expires_in_sec": 900
}
```

### `POST /stop`
Stops tracking/camera and invalidates local token state.

### `GET /status`
Returns running state, auth state, lock state, and camera capabilities.

## Autostart (Windows)
Install:
```powershell
powershell -ExecutionPolicy Bypass -File backend/agent/install_autostart_windows.ps1
```

Uninstall:
```powershell
powershell -ExecutionPolicy Bypass -File backend/agent/uninstall_autostart_windows.ps1
```

## Autostart (macOS)
Install:
```bash
bash backend/agent/install_autostart_macos.sh
```

Uninstall:
```bash
bash backend/agent/uninstall_autostart_macos.sh
```

## Autostart (Linux)
Install:
```bash
bash backend/agent/install_autostart_linux.sh
```

Uninstall:
```bash
bash backend/agent/uninstall_autostart_linux.sh
```

## Privacy guarantees
- No keystroke content
- No raw terminal transcripts
- No biometric identity recognition
- No raw clipboard/file content upload by default
- File paths sanitized/hashed before telemetry
