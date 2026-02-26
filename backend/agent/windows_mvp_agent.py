"""Admin View Desktop Security Agent (Windows MVP, privacy-first).

Capabilities:
- AES-256-GCM encryption for files inside protected directories.
- Decryption key lock/unlock based on monitoring status + consent.
- Terminal/process/critical activity metadata telemetry (no command capture).
- Graceful degrade when backend/Kafka unavailable (local spool queue).

This module is additive and does not modify existing web/backend structure.
"""

from __future__ import annotations

import base64
import hashlib
import http.server
import json
import os
import queue
import re
import secrets
import shutil
import threading
import time
import urllib.parse
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

import requests

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except Exception as exc:  # pragma: no cover
    raise RuntimeError(
        "cryptography package is required for AES-256-GCM. Install: pip install cryptography"
    ) from exc


API_BASE = os.getenv("EMPLOYEE_API_BASE", "http://localhost:5000/api")
EMPLOYEE_TOKEN = os.getenv("EMPLOYEE_TOKEN", "")
EMPLOYEE_EMAIL = os.getenv("EMPLOYEE_EMAIL", "")
EMPLOYEE_PASSWORD = os.getenv("EMPLOYEE_PASSWORD", "")
DEVICE_ID = os.getenv("DEVICE_ID", "win-agent-dev")
MONITORING_POLL_SEC = int(os.getenv("AGENT_MONITORING_POLL_SEC", "10"))
CONSENT_POLL_SEC = int(os.getenv("AGENT_CONSENT_POLL_SEC", "60"))
BATCH_SECONDS = int(os.getenv("AGENT_BATCH_SEC", "5"))
SPOOL_FILE = Path(os.getenv("AGENT_SPOOL_FILE", "backend/agent/telemetry_spool.jsonl"))
CONFIG_FILE = Path(os.getenv("AGENT_SECURITY_CONFIG", "backend/agent/security_config.json"))


TERMINAL_NAMES = {
    "cmd.exe",
    "powershell.exe",
    "wsl.exe",
    "terminal.app",
    "iterm",
    "bash",
    "zsh",
    "gnome-terminal",
    "konsole",
}

SCREEN_RECORDERS = {"obs64.exe", "obs.exe", "screenrec.exe", "camtasia.exe", "bandicam.exe"}
COMPRESSION_TOOLS = {"7z.exe", "winrar.exe", "rar.exe", "zip.exe"}


PII_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
TOKEN_RE = re.compile(r"[A-Za-z0-9-_]{20,}")
NUMBER_RE = re.compile(r"\b\d{6,}\b")


@dataclass
class TelemetryEvent:
    event_type: str
    payload: Dict[str, Any]

    def as_dict(self) -> Dict[str, Any]:
        return {
            "eventType": self.event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "source": "desktop-agent",
            "payload": self.payload,
        }


class AuthClient:
    def __init__(self) -> None:
        self.token = EMPLOYEE_TOKEN
        self.email = EMPLOYEE_EMAIL
        self.password = EMPLOYEE_PASSWORD

    def get_token(self) -> str:
        return self.token or ""

    def login_if_needed(self) -> bool:
        if self.token:
            return True
        if not self.email or not self.password:
            return False
        try:
            response = requests.post(
                f"{API_BASE}/auth/employee/login",
                headers={"Content-Type": "application/json"},
                data=json.dumps({"email": self.email, "password": self.password}),
                timeout=8,
            )
            if response.status_code != 200:
                return False
            payload = response.json()
            token = payload.get("token")
            if not token:
                return False
            self.token = token
            return True
        except Exception:
            return False

    def invalidate(self) -> None:
        self.token = ""

    def set_token(self, token: str) -> None:
        self.token = token or ""


class ConfigLoader:
    @staticmethod
    def load() -> Dict[str, Any]:
        if not CONFIG_FILE.exists():
            return {
                "protected_paths": [r"C:\\AdminViewProtected\\"],
                "encryption_algorithm": "AES-256-GCM",
                "auto_encrypt_new_files": True,
                "lock_on_monitoring_inactive": True,
            }
        raw = CONFIG_FILE.read_text(encoding="utf-8-sig")
        return json.loads(raw)


class EncryptionEngine:
    def __init__(self, protected_paths: Iterable[str]) -> None:
        self.protected_paths = [Path(path) for path in protected_paths]
        self.session_key: Optional[bytes] = None
        self.session_key_id: str = ""
        self.meta_store: Dict[str, Dict[str, Any]] = {}

    def is_protected(self, file_path: Path) -> bool:
        normalized = file_path.resolve()
        for protected in self.protected_paths:
            try:
                if normalized.is_relative_to(protected.resolve()):
                    return True
            except Exception:
                continue
        return False

    def set_session_key(self, key_b64: str, key_id: str = "") -> None:
        raw = base64.b64decode(key_b64)
        if len(raw) < 32:
            raise ValueError("Invalid session key length")
        self.session_key = raw[:32]
        self.session_key_id = key_id

    def revoke_session_key(self) -> None:
        self.session_key = None
        self.session_key_id = ""

    def encrypt_file(self, file_path: Path) -> Optional[Path]:
        if not self.session_key or not file_path.exists() or file_path.suffix == ".avenc":
            return None
        plaintext = file_path.read_bytes()
        nonce = secrets.token_bytes(12)
        aad = str(file_path.name).encode("utf-8", errors="ignore")
        ciphertext = AESGCM(self.session_key).encrypt(nonce, plaintext, aad)
        out_path = file_path.with_suffix(file_path.suffix + ".avenc")
        out_path.write_bytes(nonce + ciphertext)
        file_path.unlink(missing_ok=True)

        path_hash = hashlib.sha256(str(file_path).encode("utf-8", errors="ignore")).hexdigest()
        self.meta_store[path_hash] = {
            "file_path_hash": path_hash,
            "encrypted_key_id": self.session_key_id,
            "last_access_timestamp": datetime.now(timezone.utc).isoformat(),
            "file_extension": file_path.suffix.lower() or "unknown",
            "size_bucket": self._size_bucket(len(plaintext)),
        }
        return out_path

    def decrypt_to_memory(self, file_path: Path) -> Optional[bytes]:
        if not self.session_key or not file_path.exists() or file_path.suffix != ".avenc":
            return None
        data = file_path.read_bytes()
        nonce, ciphertext = data[:12], data[12:]
        aad = str(file_path.stem).encode("utf-8", errors="ignore")
        return AESGCM(self.session_key).decrypt(nonce, ciphertext, aad)

    @staticmethod
    def _size_bucket(size_bytes: int) -> str:
        mb = size_bytes / (1024 * 1024)
        if mb < 1:
            return "<1MB"
        if mb < 10:
            return "1-10MB"
        if mb < 100:
            return "10-100MB"
        return "100MB+"


class TelemetryClient:
    def __init__(self, auth: AuthClient) -> None:
        self.auth = auth
        self.pending = queue.Queue()
        self.spool_lock = threading.Lock()
        self._load_spool()

    def headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.auth.get_token()}",
            "X-Device-Id": DEVICE_ID,
            "Content-Type": "application/json",
        }

    def enqueue(self, event: TelemetryEvent) -> None:
        self.pending.put(event.as_dict())

    def flush(self, session_id: str) -> None:
        if self.pending.empty():
            return

        events: List[Dict[str, Any]] = []
        while not self.pending.empty() and len(events) < 100:
            events.append(self.pending.get_nowait())

        payload = {
            "sessionId": session_id,
            "deviceId": DEVICE_ID,
            "events": events,
        }

        try:
            if not self.auth.login_if_needed():
                self._spool(events)
                return
            resp = requests.post(
                f"{API_BASE}/agent/telemetry",
                headers=self.headers(),
                data=json.dumps(payload),
                timeout=8,
            )
            if resp.status_code in (401, 403):
                self.auth.invalidate()
                self._spool(events)
                return
            if resp.status_code >= 300:
                self._spool(events)
        except Exception:
            self._spool(events)

    def _spool(self, events: List[Dict[str, Any]]) -> None:
        with self.spool_lock:
            SPOOL_FILE.parent.mkdir(parents=True, exist_ok=True)
            with SPOOL_FILE.open("a", encoding="utf-8") as fp:
                for event in events:
                    fp.write(json.dumps(event) + "\n")

    def _load_spool(self) -> None:
        if not SPOOL_FILE.exists():
            return
        lines = SPOOL_FILE.read_text(encoding="utf-8").splitlines()
        for line in lines[-500:]:
            try:
                self.pending.put(json.loads(line))
            except Exception:
                continue
        SPOOL_FILE.unlink(missing_ok=True)


class PolicyEngine:
    def __init__(self, encryption: EncryptionEngine, telemetry: TelemetryClient, auth: AuthClient) -> None:
        self.encryption = encryption
        self.telemetry = telemetry
        self.auth = auth
        self.session_id = ""
        self.monitoring_active = False
        self.consent_active = False
        self.session_active = False
        self.last_policy_state = "LOCKED"

    def _auth_headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.auth.get_token()}",
            "X-Device-Id": DEVICE_ID,
        }

    def poll_monitoring_status(self) -> None:
        try:
            if not self.auth.login_if_needed():
                self._lockdown("auth_unavailable")
                return
            resp = requests.get(
                f"{API_BASE}/monitoring/status",
                headers=self._auth_headers(),
                timeout=5,
            )
            if resp.status_code in (401, 403):
                self.auth.invalidate()
                self._lockdown("auth_rejected")
                return
            if resp.status_code != 200:
                self._lockdown("monitoring_status_unavailable")
                return
            data = resp.json()
            self.session_active = bool(data.get("session_active"))
            self.consent_active = bool(data.get("consent"))
            self.monitoring_active = bool(data.get("tracking_active"))
            self.session_id = data.get("sessionId") or self.session_id

            if self.session_active and self.consent_active and self.monitoring_active:
                self._unlock()
            else:
                self._lockdown("monitoring_inactive")
        except Exception:
            self._lockdown("monitoring_poll_error")

    def _unlock(self) -> None:
        try:
            if not self.auth.login_if_needed():
                self._lockdown("auth_unavailable")
                return
            resp = requests.get(
                f"{API_BASE}/security/decryption-key",
                headers=self._auth_headers(),
                timeout=5,
            )
            if resp.status_code in (401, 403):
                self.auth.invalidate()
                self._lockdown("auth_rejected")
                return
            if resp.status_code != 200:
                self._lockdown("decryption_key_denied")
                return
            data = resp.json()
            self.encryption.set_session_key(data["session_key"], key_id=data.get("key_id", ""))
            if self.last_policy_state != "UNLOCKED":
                self.telemetry.enqueue(
                    TelemetryEvent(
                        "security_lock_state_changed",
                        {
                            "state": "UNLOCKED",
                            "policy": data.get("policy", "monitoring_active"),
                        },
                    )
                )
            self.last_policy_state = "UNLOCKED"
        except Exception:
            self._lockdown("decryption_key_error")

    def _lockdown(self, reason: str) -> None:
        self.encryption.revoke_session_key()
        if self.last_policy_state != "LOCKED":
            self.telemetry.enqueue(
                TelemetryEvent(
                    "security_lock_state_changed",
                    {
                        "state": "LOCKED",
                        "reason": reason,
                    },
                )
            )
        self.last_policy_state = "LOCKED"


class ProcessMonitor:
    def __init__(self, telemetry: TelemetryClient) -> None:
        self.telemetry = telemetry

    def emit_process_event(self, process_name: str, event_type: str = "process_start") -> None:
        name = (process_name or "").lower()
        payload = {
            "process_name": process_name,
            "risk_level": "low",
            "event": event_type,
        }
        if name in TERMINAL_NAMES:
            payload["risk_level"] = "high"
            self.telemetry.enqueue(TelemetryEvent("terminal_detected", payload))
            return
        if name in SCREEN_RECORDERS:
            payload["risk_level"] = "high"
            self.telemetry.enqueue(TelemetryEvent("screen_recording_detected", payload))
            return
        if name in COMPRESSION_TOOLS:
            payload["risk_level"] = "medium"
            self.telemetry.enqueue(TelemetryEvent("compression_tool_detected", payload))
            return
        self.telemetry.enqueue(TelemetryEvent("process_activity", payload))

    def emit_usb_event(self, action: str) -> None:
        self.telemetry.enqueue(
            TelemetryEvent(
                "usb_activity",
                {
                    "action": action,
                    "risk_level": "medium",
                },
            )
        )


class ProtectedDirectoryWatcher:
    def __init__(self, encryption: EncryptionEngine, telemetry: TelemetryClient) -> None:
        self.encryption = encryption
        self.telemetry = telemetry

    def scan_and_encrypt(self) -> None:
        for protected in self.encryption.protected_paths:
            if not protected.exists():
                protected.mkdir(parents=True, exist_ok=True)
            for file_path in protected.rglob("*"):
                if not file_path.is_file() or file_path.suffix == ".avenc":
                    continue
                out_path = self.encryption.encrypt_file(file_path)
                if out_path:
                    self.telemetry.enqueue(
                        TelemetryEvent(
                            "file_encrypted",
                            {
                                "path_hash": hashlib.sha256(str(file_path).encode("utf-8", errors="ignore")).hexdigest(),
                                "filetype": file_path.suffix.lower() or "unknown",
                                "encrypted_name": out_path.name,
                                "risk_level": "medium",
                            },
                        )
                    )


class DesktopSecurityAgent:
    def __init__(self) -> None:
        cfg = ConfigLoader.load()
        self.auth = AuthClient()
        self.encryption = EncryptionEngine(cfg.get("protected_paths", [r"C:\\AdminViewProtected\\"]))
        self.telemetry = TelemetryClient(self.auth)
        self.policy = PolicyEngine(self.encryption, self.telemetry, self.auth)
        self.proc_monitor = ProcessMonitor(self.telemetry)
        self.watcher = ProtectedDirectoryWatcher(self.encryption, self.telemetry)
        self.running = False
        self._bootstrap_server: Optional[http.server.HTTPServer] = None
        self._bootstrap_thread: Optional[threading.Thread] = None

    def run(self) -> None:
        self.running = True
        self.start_bootstrap_listener()
        next_monitoring_poll = 0.0
        next_encrypt_scan = 0.0
        next_process_heartbeat = 0.0

        while self.running:
            now = time.time()

            if now >= next_monitoring_poll:
                self.policy.poll_monitoring_status()
                next_monitoring_poll = now + MONITORING_POLL_SEC

            if now >= next_encrypt_scan:
                if self.policy.last_policy_state == "UNLOCKED":
                    self.watcher.scan_and_encrypt()
                next_encrypt_scan = now + 3

            if now >= next_process_heartbeat:
                # TODO: Replace with real process hooks (psutil + OS-specific events).
                # Metadata-only simulation heartbeat event.
                self.proc_monitor.emit_process_event("explorer.exe", event_type="heartbeat")
                next_process_heartbeat = now + 10

            self.telemetry.flush(self.policy.session_id)
            time.sleep(0.2)

    def stop(self) -> None:
        self.running = False
        if self._bootstrap_server:
            self._bootstrap_server.shutdown()
            self._bootstrap_server.server_close()
            self._bootstrap_server = None
        self.policy._lockdown("agent_shutdown")
        self.telemetry.flush(self.policy.session_id)

    def start_bootstrap_listener(self) -> None:
        port = int(os.getenv("AGENT_BRIDGE_PORT", "47821"))
        auth = self.auth

        class Handler(http.server.BaseHTTPRequestHandler):
            def _cors(self) -> None:
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")

            def do_OPTIONS(self) -> None:
                self.send_response(204)
                self._cors()
                self.end_headers()

            def do_POST(self) -> None:  # noqa: N802
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path != "/bootstrap":
                    self.send_response(404)
                    self._cors()
                    self.end_headers()
                    return
                try:
                    length = int(self.headers.get("Content-Length", "0"))
                    body = self.rfile.read(length) if length > 0 else b"{}"
                    payload = json.loads(body.decode("utf-8", errors="ignore"))
                    token = payload.get("token", "")
                    if not token:
                        self.send_response(400)
                        self._cors()
                        self.end_headers()
                        self.wfile.write(b'{\"success\":false,\"message\":\"token required\"}')
                        return
                    auth.set_token(token)
                    self.send_response(200)
                    self._cors()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{\"success\":true}')
                except Exception:
                    self.send_response(500)
                    self._cors()
                    self.end_headers()

            def log_message(self, _format: str, *_args: Any) -> None:
                return

        self._bootstrap_server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self._bootstrap_thread = threading.Thread(
            target=self._bootstrap_server.serve_forever,
            daemon=True,
            name="agent-bridge-server",
        )
        self._bootstrap_thread.start()


if __name__ == "__main__":
    if not EMPLOYEE_TOKEN and (not EMPLOYEE_EMAIL or not EMPLOYEE_PASSWORD):
        raise RuntimeError(
            "Provide EMPLOYEE_TOKEN or EMPLOYEE_EMAIL + EMPLOYEE_PASSWORD to run desktop agent"
        )

    print("Starting Admin View Desktop Security Agent...")
    agent = DesktopSecurityAgent()
    try:
        agent.run()
    except KeyboardInterrupt:
        agent.stop()
        print("Agent stopped")
