"""Windows MVP Desktop Agent (privacy-first scaffold).

This agent is an optional companion process. It captures only sanitized metadata:
- active app/process
- redacted window title
- clipboard metadata (hash/length/classification)
- best-effort file access indicators from watched directories

No raw keystrokes. No biometric identity. No raw clipboard text by default.
"""

from __future__ import annotations

import hashlib
import json
import os
import queue
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import requests

API_BASE = os.getenv("EMPLOYEE_API_BASE", "http://localhost:5000/api")
EMPLOYEE_TOKEN = os.getenv("EMPLOYEE_TOKEN", "")
DEVICE_ID = os.getenv("DEVICE_ID", "win-agent-dev")
POLL_SECONDS = int(os.getenv("AGENT_CONSENT_POLL_SEC", "60"))
BATCH_SECONDS = int(os.getenv("AGENT_BATCH_SEC", "5"))
WATCH_DIRS = [
    Path.home() / "Desktop",
    Path.home() / "Downloads",
    Path.home() / "Documents",
]

PII_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
CRED_RE = re.compile(r"\b(password|passwd|pwd|secret|token|api[_-]?key)\b", re.IGNORECASE)
CODE_RE = re.compile(r"(function\s+\w+|class\s+\w+|const\s+\w+\s*=|import\s+.+from)", re.IGNORECASE)


@dataclass
class TelemetryEvent:
    eventType: str
    payload: Dict[str, Any]
    source: str = "desktop-agent"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "eventType": self.eventType,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "source": self.source,
            "payload": self.payload,
        }


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8", errors="ignore")).hexdigest()


def classify_text(value: str) -> str:
    if CRED_RE.search(value):
        return "credential"
    if PII_RE.search(value):
        return "pii"
    if CODE_RE.search(value):
        return "code"
    return "normal"


def redact_preview(value: str) -> str:
    return re.sub(r"[A-Za-z0-9]", "*", value[:20])


class DesktopAgent:
    def __init__(self) -> None:
        self.running = False
        self.consent_enabled = False
        self.events: "queue.Queue[TelemetryEvent]" = queue.Queue()
        self.last_sent = time.time()

    def headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {EMPLOYEE_TOKEN}",
            "X-Device-Id": DEVICE_ID,
            "Content-Type": "application/json",
        }

    def check_consent(self) -> bool:
        if not EMPLOYEE_TOKEN:
            return False
        try:
            response = requests.get(
                f"{API_BASE}/consent/status",
                headers=self.headers(),
                params={"deviceId": DEVICE_ID},
                timeout=5,
            )
            if response.status_code != 200:
                return False
            data = response.json()
            return bool(data.get("consentEnabled") or data.get("consent"))
        except Exception:
            return False

    def add_clipboard_text(self, text: str) -> None:
        text = text or ""
        if not text:
            return
        self.events.put(
            TelemetryEvent(
                eventType="clipboard_update",
                payload={
                    "clipboard": {
                        "hash": sha256(text),
                        "length": len(text),
                        "classification": classify_text(text),
                        "redacted_preview": redact_preview(text),
                    }
                },
            )
        )

    def add_window_focus(self, process_name: str, title: str) -> None:
        safe_title = PII_RE.sub("[email]", title or "")
        safe_title = re.sub(r"\b\d{6,}\b", "[number]", safe_title)
        self.events.put(
            TelemetryEvent(
                eventType="window_focus",
                payload={"process": process_name, "windowTitle": safe_title},
            )
        )

    def add_file_event(self, path: Path, action: str = "open") -> None:
        if not path:
            return
        directory_class = "WorkRepo"
        lower_parent = str(path.parent).lower()
        if "downloads" in lower_parent:
            directory_class = "Downloads"
        elif "desktop" in lower_parent:
            directory_class = "Desktop"
        self.events.put(
            TelemetryEvent(
                eventType="file_open",
                payload={
                    "action": action,
                    "file": {
                        "extension": path.suffix.lower() or "unknown",
                        "basename": path.name[:48],
                        "path_hash": sha256(str(path)),
                        "directory_class": directory_class,
                    },
                },
            )
        )

    def flush(self) -> None:
        if not self.consent_enabled:
            while not self.events.empty():
                _ = self.events.get_nowait()
            return

        items: List[Dict[str, Any]] = []
        while not self.events.empty() and len(items) < 100:
            items.append(self.events.get_nowait().to_dict())

        if not items:
            return

        payload = {"deviceId": DEVICE_ID, "events": items}
        try:
            resp = requests.post(
                f"{API_BASE}/agent/telemetry",
                headers=self.headers(),
                data=json.dumps(payload),
                timeout=10,
            )
            if resp.status_code in (401, 403):
                self.consent_enabled = False
        except Exception:
            # Graceful degrade in local dev.
            pass

    def run(self) -> None:
        self.running = True
        next_consent_check = 0.0
        while self.running:
            now = time.time()
            if now >= next_consent_check:
                self.consent_enabled = self.check_consent()
                next_consent_check = now + POLL_SECONDS
            if now - self.last_sent >= BATCH_SECONDS:
                self.flush()
                self.last_sent = now
            time.sleep(0.2)


if __name__ == "__main__":
    # TODO: integrate Win32 listeners:
    # - clipboard listener (WM_CLIPBOARDUPDATE)
    # - active window polling (pywin32)
    # - filesystem watcher for Desktop/Downloads/Documents
    agent = DesktopAgent()
    print("Starting Admin View Windows MVP Agent...")
    try:
        agent.run()
    except KeyboardInterrupt:
        pass
