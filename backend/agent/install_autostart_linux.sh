#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AGENT_SCRIPT="$ROOT_DIR/backend/agent/windows_mvp_agent.py"
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3 || command -v python)}"

if [[ -z "${PYTHON_BIN:-}" ]]; then
  echo "python not found"
  exit 1
fi

UNIT_DIR="$HOME/.config/systemd/user"
UNIT_FILE="$UNIT_DIR/adminview-agent.service"
mkdir -p "$UNIT_DIR"

cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Admin View Desktop Agent
After=network.target

[Service]
Type=simple
ExecStart=${PYTHON_BIN} ${AGENT_SCRIPT}
Restart=always
RestartSec=5
Environment=EMPLOYEE_API_BASE=http://localhost:5000/api

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now adminview-agent.service
echo "Installed systemd user service at $UNIT_FILE"
