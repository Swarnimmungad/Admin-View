#!/usr/bin/env bash
set -euo pipefail

UNIT_FILE="$HOME/.config/systemd/user/adminview-agent.service"
systemctl --user disable --now adminview-agent.service >/dev/null 2>&1 || true
rm -f "$UNIT_FILE"
systemctl --user daemon-reload
echo "Removed systemd user service: $UNIT_FILE"
