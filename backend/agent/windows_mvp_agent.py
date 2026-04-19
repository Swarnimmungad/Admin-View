"""Admin View Desktop Security Agent (Windows MVP, privacy-first).

Capabilities:
- AES-256-GCM encryption for files inside protected directories.
- Decryption key lock/unlock based on monitoring status + consent.
- Terminal/process/critical activity telemetry with sanitized command previews.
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
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

import requests

from persistence_manager import PersistenceManager

try:
    import psutil  # type: ignore
except Exception:  # pragma: no cover
    psutil = None

try:
    import cv2  # type: ignore
except Exception:  # pragma: no cover
    cv2 = None

try:
    import mediapipe as mp  # type: ignore
except Exception:  # pragma: no cover
    mp = None

try:
    import numpy as np  # type: ignore
except Exception:  # pragma: no cover
    np = None

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except Exception as exc:  # pragma: no cover
    raise RuntimeError(
        "cryptography package is required for AES-256-GCM. Install: pip install cryptography"
    ) from exc


def _load_agent_env_file() -> None:
    env_path = Path(__file__).resolve().parent / ".env"
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))
    except Exception as exc:
        print(f"[Agent] Failed to load backend/agent/.env: {exc}")


_load_agent_env_file()

API_BASE = os.getenv("EMPLOYEE_API_BASE", "http://localhost:5000/api")
EMPLOYEE_TOKEN = os.getenv("EMPLOYEE_TOKEN", "")
DEVICE_ID = os.getenv("DEVICE_ID", "win-agent-dev")
MONITORING_POLL_SEC = int(os.getenv("AGENT_MONITORING_POLL_SEC", "10"))
CONSENT_POLL_SEC = int(os.getenv("AGENT_CONSENT_POLL_SEC", "60"))
BATCH_SECONDS = int(os.getenv("AGENT_BATCH_SEC", "5"))
SPOOL_FILE = Path(os.getenv("AGENT_SPOOL_FILE", "backend/agent/telemetry_spool.jsonl"))
CONFIG_FILE = Path(os.getenv("AGENT_SECURITY_CONFIG", "backend/agent/security_config.json"))
TOKEN_CACHE_FILE = Path(os.getenv("AGENT_TOKEN_CACHE_FILE", "backend/agent/agent_token_cache.json"))
CONTROL_PORT = int(os.getenv("AGENT_CONTROL_PORT", "17777"))
CONTROL_BIND_HOST = os.getenv("AGENT_BIND_HOST", "0.0.0.0")
AGENT_SECRET = os.getenv("AGENT_SECRET", "adminview-agent-2026")
IS_DEV = os.environ.get("AGENT_ENV", "development") == "development"
SHOW_DEV_UNLOCK_CODE = (
    os.getenv("AGENT_SHOW_DEV_UNLOCK_CODE", "true" if IS_DEV else "false").lower()
    == "true"
)
ALLOW_DEV_ESCAPE = (
    os.getenv("AGENT_ENABLE_DEV_ESCAPE", "true" if IS_DEV else "false").lower()
    == "true"
)
CAMERA_ENABLED_DEFAULT = os.getenv("AGENT_CAMERA_ENABLED", "true").lower() == "true"
CAMERA_IN_AGENT = os.getenv("CAMERA_IN_AGENT", "false").lower() == "true"
CAMERA_FPS = float(os.getenv("AGENT_CAMERA_FPS", "1.5"))
CAMERA_RETRY_BASE_SEC = int(os.getenv("AGENT_CAMERA_RETRY_BASE_SEC", "30"))
CAMERA_RETRY_MAX_SEC = int(os.getenv("AGENT_CAMERA_RETRY_MAX_SEC", "300"))
BACKEND_URL = os.getenv("EMPLOYEE_BACKEND_BASE", "http://localhost:5000")
AGENT_DIR = Path(__file__).resolve().parent
OVERLAY_PY = str(AGENT_DIR / "lock_overlay.py")
WATCHDOG_PY = str(AGENT_DIR / "watchdog.py")
PYTHON = sys.executable
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


SAFE_HEAD_POSE_DATA = {
    "headDown": False,
    "eyesLookingDown": False,
    "pitchAngleDegrees": 0.0,
    "gazeScore": 0.5,
    "postureLabel": "NEUTRAL",
    "sustainedHeadDownSeconds": 0.0,
}


def _safe_head_pose_payload(**overrides: Any) -> Dict[str, Any]:
    payload = dict(SAFE_HEAD_POSE_DATA)
    payload.update(overrides)
    return payload


TERMINAL_NAMES = {
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "wsl.exe",
    "windowsterminal.exe",
    "wt.exe",
    "terminal.app",
    "iterm",
    "bash",
    "zsh",
    "gnome-terminal",
    "konsole",
}

SCREEN_RECORDERS = {"obs64.exe", "obs.exe", "screenrec.exe", "camtasia.exe", "bandicam.exe"}
COMPRESSION_TOOLS = {"7z.exe", "winrar.exe", "rar.exe", "zip.exe"}
SUSPICIOUS_DOMAINS = [
    "drive.google.com", "docs.google.com", "dropbox.com", "www.dropbox.com",
    "wetransfer.com", "we.tl", "onedrive.live.com", "mail.google.com",
    "mail.yahoo.com", "outlook.live.com", "mega.nz", "mediafire.com",
    "sendspace.com", "gofile.io",
]
BROWSER_PROCESS_NAMES = {"chrome.exe", "firefox.exe", "msedge.exe", "brave.exe", "opera.exe"}
COMMAND_PROCESS_NAMES = TERMINAL_NAMES | {
    "curl.exe",
    "certutil.exe",
    "bitsadmin.exe",
    "reg.exe",
    "schtasks.exe",
    "wevtutil.exe",
    "vssadmin.exe",
    "bcdedit.exe",
    "wmic.exe",
    "net.exe",
    "net1.exe",
    "robocopy.exe",
    "xcopy.exe",
}
_reverse_dns_cache: Dict[str, str] = {}
_browser_bytes_sent_prev = 0


PII_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
TOKEN_RE = re.compile(r"[A-Za-z0-9-_]{20,}")
NUMBER_RE = re.compile(r"\b\d{6,}\b")

# Terminal violation cooldown
_terminal_last_reported: Dict[str, float] = {}
TERMINAL_REPORT_INTERVAL = 30  # seconds
_terminal_command_last_reported: Dict[str, float] = {}
TERMINAL_COMMAND_REPORT_INTERVAL = 15  # seconds
agent_state: Dict[str, Any] = {
    "is_locked": False,
    "unlock_code": None,
    "force_unlock": False,
    "lock_reason": "",
    "shell_hidden": False,
    "overlay_process": None,
    "watchdog_process": None,
}

DANGEROUS_TERMINAL_RULES = [
    {
        "code": "ENCODED_POWERSHELL",
        "pattern": re.compile(r"(powershell|pwsh)(?:\.exe)?\s+.*-(?:enc|encodedcommand)\b", re.IGNORECASE),
        "severity": "critical",
        "block": True,
        "description": "Encoded PowerShell execution",
    },
    {
        "code": "REMOTE_DOWNLOAD",
        "pattern": re.compile(
            r"(invoke-webrequest|iwr|curl(?:\.exe)?|wget|certutil(?:\.exe)?\s+-urlcache|bitsadmin(?:\.exe)?)"
            r".*(https?://|ftp://)",
            re.IGNORECASE,
        ),
        "severity": "high",
        "block": True,
        "description": "Remote download or fetch command",
    },
    {
        "code": "SHADOW_DELETE",
        "pattern": re.compile(r"(vssadmin|wmic)\b.*\b(delete|shadowcopy)\b", re.IGNORECASE),
        "severity": "critical",
        "block": True,
        "description": "Shadow copy deletion",
    },
    {
        "code": "EVENT_LOG_CLEAR",
        "pattern": re.compile(r"wevtutil(?:\.exe)?\s+cl\b", re.IGNORECASE),
        "severity": "critical",
        "block": True,
        "description": "Event log clearing attempt",
    },
    {
        "code": "RECURSIVE_DELETE",
        "pattern": re.compile(
            r"(remove-item|rm|rmdir|del)(?:\.exe)?\b.*(?:-recurse|/s)\b.*(?:-force|/q|/f)\b",
            re.IGNORECASE,
        ),
        "severity": "critical",
        "block": True,
        "description": "Recursive forced deletion",
    },
    {
        "code": "PERSISTENCE_MODIFICATION",
        "pattern": re.compile(r"(schtasks|reg)\b.*\b(create|add)\b.*\b(run|runonce)\b", re.IGNORECASE),
        "severity": "high",
        "block": True,
        "description": "Persistence-oriented scheduled task or autorun change",
    },
]


def should_report_terminal(employee_id: str) -> bool:
    now = time.time()
    last = _terminal_last_reported.get(employee_id, 0)
    if now - last < TERMINAL_REPORT_INTERVAL:
        return False
    _terminal_last_reported[employee_id] = now
    return True


def should_report_terminal_command(employee_id: str, fingerprint: str) -> bool:
    now = time.time()
    key = f"{employee_id}:{fingerprint}"
    last = _terminal_command_last_reported.get(key, 0)
    if now - last < TERMINAL_COMMAND_REPORT_INTERVAL:
        return False
    _terminal_command_last_reported[key] = now
    return True


def sanitize_command_preview(command_text: str) -> str:
    value = " ".join(str(command_text or "").split())
    if not value:
        return ""
    value = PII_RE.sub("[email]", value)
    value = TOKEN_RE.sub("[token]", value)
    value = NUMBER_RE.sub("[number]", value)
    return value[:240]


def normalize_cmdline(cmdline: Any) -> List[str]:
    if isinstance(cmdline, (list, tuple)):
        return [str(part).strip() for part in cmdline if str(part).strip()]
    if cmdline is None:
        return []
    text = str(cmdline).strip()
    return [text] if text else []


def extract_command_preview(process_name: str, cmdline: Any) -> str:
    parts = normalize_cmdline(cmdline)
    if not parts:
        return ""
    joined = " ".join(parts)
    executable = (process_name or "").lower()
    basename = Path(parts[0]).name.lower() if parts else ""
    if len(parts) == 1 and basename == executable:
        return ""
    return sanitize_command_preview(joined)


def classify_terminal_command(command_text: str) -> Dict[str, Any]:
    normalized = str(command_text or "").strip()
    if not normalized:
        return {
            "risk_level": "low",
            "should_block": False,
            "matches": [],
        }

    matches: List[Dict[str, str]] = []
    highest_rank = 1
    should_block = False
    severity_rank = {"low": 1, "medium": 2, "high": 3, "critical": 4}

    for rule in DANGEROUS_TERMINAL_RULES:
        if rule["pattern"].search(normalized):
            severity = str(rule["severity"])
            matches.append(
                {
                    "code": str(rule["code"]),
                    "severity": severity,
                    "description": str(rule["description"]),
                }
            )
            highest_rank = max(highest_rank, severity_rank.get(severity, 1))
            should_block = should_block or bool(rule.get("block"))

    severity_by_rank = {1: "low", 2: "medium", 3: "high", 4: "critical"}
    return {
        "risk_level": severity_by_rank.get(highest_rank, "low"),
        "should_block": should_block,
        "matches": matches,
    }


def terminate_process_by_pid(pid: Optional[int]) -> bool:
    if psutil is None or not pid:
        return False
    try:
        process = psutil.Process(int(pid))
        process.terminate()
        try:
            process.wait(timeout=2)
        except Exception:
            process.kill()
        return True
    except Exception:
        return False


def get_local_ip() -> str:
    """Get this machine's local network IP address."""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except Exception:
        return "127.0.0.1"


def _decode_jwt_payload(token: str) -> Dict[str, Any]:
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return {}
        payload = parts[1]
        padding = "=" * (-len(payload) % 4)
        raw = base64.urlsafe_b64decode(payload + padding)
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {}


def get_employee_identifier(auth: "AuthClient") -> str:
    payload = _decode_jwt_payload(auth.get_token() or "")
    return (
        str(
            payload.get("employeeId")
            or payload.get("employee_id")
            or payload.get("sub")
            or ""
        ).strip()
    )


def _terminate_script_processes(script_name: str) -> None:
    if psutil is None:
        return
    current_pid = os.getpid()
    for process in psutil.process_iter(["pid", "cmdline"]):
        try:
            if process.info["pid"] == current_pid:
                continue
            cmdline = process.info.get("cmdline") or []
            if any(script_name in part for part in cmdline):
                process.terminate()
        except Exception:
            pass


def start_watchdog() -> None:
    _terminate_script_processes("watchdog.py")
    process = agent_state.get("watchdog_process")
    if process and process.poll() is None:
        return
    try:
        agent_state["watchdog_process"] = subprocess.Popen(
            [PYTHON, WATCHDOG_PY],
            creationflags=CREATE_NO_WINDOW,
        )
        print("[Agent] Watchdog started.")
    except Exception as exc:
        print(f"[Agent] Failed to start watchdog: {exc}")


def _spawn_overlay(
    employee_id: str,
    reason: str,
    session_id: str,
    unlock_code: str = "",
) -> None:
    args = [
        PYTHON,
        OVERLAY_PY,
        "--employee-id",
        employee_id,
        "--session-id",
        session_id or "",
        "--reason",
        reason,
        "--backend-url",
        BACKEND_URL,
        "--agent-secret",
        AGENT_SECRET,
    ]
    if SHOW_DEV_UNLOCK_CODE and unlock_code:
        args.extend(["--dev-mode", "--unlock-code", unlock_code])
    try:
        _terminate_script_processes("lock_overlay.py")
        process = agent_state.get("overlay_process")
        if process and process.poll() is None:
            process.terminate()
        agent_state["overlay_process"] = subprocess.Popen(
            args,
            creationflags=CREATE_NO_WINDOW,
        )
    except Exception as exc:
        print(f"[Agent] Failed to spawn overlay: {exc}")


def restore_lock_if_needed() -> None:
    agent_env = os.environ.get("AGENT_ENV", "development")
    if agent_env == "development":
        print("[Agent] DEV MODE: skipping lock restore on startup")
        return

    state = PersistenceManager.get_lock_state()
    if not state or not state.get("locked"):
        return
    if state.get("noRestoreOnReboot"):
        print("[Agent] noRestoreOnReboot flag set - clearing lock state, not restoring")
        PersistenceManager.clear_lock_state()
        return

    print("[Agent] Lock state found - restoring lock screen.")
    employee_id = str(state.get("employeeId") or "")
    try:
        response = requests.get(
            f"{BACKEND_URL}/api/agent/lock-status/{employee_id}",
            headers={"X-Agent-Secret": AGENT_SECRET},
            timeout=5,
        )
        data = response.json() if response.ok else {}
        if data.get("isLocked") is False or data.get("forceUnlock") is True:
            PersistenceManager.clear_lock_state(employee_id)
            agent_state["is_locked"] = False
            agent_state["unlock_code"] = None
            return
    except Exception:
        pass
    agent_state["is_locked"] = True
    agent_state["lock_reason"] = str(state.get("reason") or "")
    agent_state["unlock_code"] = state.get("unlockCode") or None
    _spawn_overlay(
        employee_id=employee_id or DEVICE_ID,
        reason=str(state.get("reason") or "Policy violation"),
        session_id=str(state.get("sessionId") or ""),
        unlock_code=str(state.get("unlockCode") or ""),
    )


def show_lock_overlay(
    reason: str,
    auth: "AuthClient",
    unlock_code: Optional[str] = None,
) -> None:
    """Show a top-most unlock prompt while the machine is considered locked."""
    def set_windows_shell_visibility(visible: bool) -> None:
        if os.name != "nt":
            return
        try:
            import ctypes

            user32 = ctypes.windll.user32
            SW_HIDE = 0
            SW_SHOW = 5
            for class_name in ("Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
                hwnd = user32.FindWindowW(class_name, None)
                if hwnd:
                    user32.ShowWindow(hwnd, SW_SHOW if visible else SW_HIDE)
        except Exception as exc:
            print(f"[Agent] Failed to toggle Windows shell visibility: {exc}")

    def _show() -> None:
        try:
            import tkinter as tk
        except Exception as exc:
            print(f"[Agent] Lock overlay unavailable: {exc}")
            return

        overlay = tk.Tk()
        overlay.title("AdminView Security Lock")
        overlay.configure(bg="#0a0a0f")
        overlay.attributes("-topmost", True)
        overlay.overrideredirect(True)
        screen_width = overlay.winfo_screenwidth()
        screen_height = overlay.winfo_screenheight()
        overlay.geometry(f"{screen_width}x{screen_height}+0+0")

        def force_cover_desktop() -> None:
            try:
                overlay.geometry(f"{screen_width}x{screen_height}+0+0")
                if os.name == "nt":
                    import ctypes

                    user32 = ctypes.windll.user32
                    hwnd = overlay.winfo_id()
                    HWND_TOPMOST = -1
                    SWP_NOSENDCHANGING = 0x0400
                    SWP_SHOWWINDOW = 0x0040
                    SM_XVIRTUALSCREEN = 76
                    SM_YVIRTUALSCREEN = 77
                    SM_CXVIRTUALSCREEN = 78
                    SM_CYVIRTUALSCREEN = 79
                    left = user32.GetSystemMetrics(SM_XVIRTUALSCREEN)
                    top = user32.GetSystemMetrics(SM_YVIRTUALSCREEN)
                    width = user32.GetSystemMetrics(SM_CXVIRTUALSCREEN) or screen_width
                    height = user32.GetSystemMetrics(SM_CYVIRTUALSCREEN) or screen_height
                    user32.SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        left,
                        top,
                        width,
                        height,
                        SWP_SHOWWINDOW | SWP_NOSENDCHANGING,
                    )
            except Exception as exc:
                print(f"[Agent] Failed to enforce full-screen lock overlay: {exc}")

        overlay.update_idletasks()
        force_cover_desktop()
        set_windows_shell_visibility(False)
        agent_state["shell_hidden"] = True
        try:
            overlay.lift()
            overlay.focus_force()
            try:
                overlay.grab_set_global()
            except Exception:
                overlay.grab_set()
        except Exception:
            pass

        container = tk.Frame(overlay, bg="#0a0a0f")
        container.pack(expand=True, fill="both")

        tk.Label(
            container,
            text="ADMINVIEW SECURITY LOCK",
            font=("Arial", 28, "bold"),
            bg="#0a0a0f",
            fg="#ffffff",
        ).pack(pady=(60, 14))

        tk.Label(
            container,
            text=f"Reason: {reason}",
            font=("Arial", 14),
            bg="#0a0a0f",
            fg="#a0a0b8",
            wraplength=620,
            justify="center",
        ).pack(pady=(0, 20))

        tk.Label(
            container,
            text="Contact your administrator for the six-digit unlock code.",
            font=("Arial", 13),
            bg="#0a0a0f",
            fg="#a0a0b8",
        ).pack(pady=(0, 20))

        if IS_DEV and SHOW_DEV_UNLOCK_CODE and unlock_code:
            dev_frame = tk.Frame(
                container,
                bg="#1a3a1a",
                highlightbackground="#22c55e",
                highlightthickness=1,
            )
            dev_frame.pack(pady=(0, 20), padx=60, fill="x")

            tk.Label(
                dev_frame,
                text="DEV MODE - Unlock Code",
                font=("Arial", 10, "bold"),
                bg="#1a3a1a",
                fg="#22c55e",
            ).pack(pady=(8, 2))

            tk.Label(
                dev_frame,
                text=unlock_code,
                font=("Arial", 32, "bold"),
                bg="#1a3a1a",
                fg="#22c55e",
            ).pack(pady=(0, 8))

            tk.Label(
                dev_frame,
                text="This box is hidden in production",
                font=("Arial", 9),
                bg="#1a3a1a",
                fg="#22c55e",
            ).pack(pady=(0, 8))

        code_var = tk.StringVar()
        error_var = tk.StringVar()

        tk.Label(
            container,
            text="Enter unlock code",
            font=("Arial", 13, "bold"),
            bg="#0a0a0f",
            fg="#ffffff",
        ).pack()

        entry = tk.Entry(
            container,
            textvariable=code_var,
            font=("Arial", 22, "bold"),
            width=10,
            justify="center",
            bg="#1a1a26",
            fg="#ffffff",
            insertbackground="#ffffff",
            relief="flat",
            bd=10,
        )
        entry.pack(pady=14)
        entry.focus_set()

        tk.Label(
            container,
            textvariable=error_var,
            font=("Arial", 12),
            bg="#0a0a0f",
            fg="#ef4444",
        ).pack()

        def close_overlay() -> None:
            agent_state["is_locked"] = False
            agent_state["force_unlock"] = False
            agent_state["unlock_code"] = None
            if agent_state.get("shell_hidden"):
                set_windows_shell_visibility(True)
                agent_state["shell_hidden"] = False
            try:
                overlay.grab_release()
            except Exception:
                pass
            try:
                overlay.destroy()
            except Exception:
                pass

        def try_unlock(_event: Any = None) -> None:
            entered_code = code_var.get().strip()
            if not entered_code:
                error_var.set("Enter the unlock code.")
                return

            employee_id = get_employee_identifier(auth)
            try:
                if employee_id:
                    response = requests.post(
                        f"{API_BASE}/employee/verify-unlock-code",
                        json={"employeeId": employee_id, "code": entered_code},
                        timeout=5,
                    )
                    result = response.json()
                    if result.get("valid"):
                        close_overlay()
                        return
            except Exception:
                pass

            local_code = str(agent_state.get("unlock_code") or "").strip()
            if local_code and entered_code == local_code:
                close_overlay()
                return

            error_var.set("Incorrect code. Contact your administrator.")
            code_var.set("")

        entry.bind("<Return>", try_unlock)

        unlock_button = tk.Button(
            container,
            text="Unlock",
            command=try_unlock,
            font=("Arial", 13, "bold"),
            bg="#4f8ef7",
            fg="#ffffff",
            relief="flat",
            padx=24,
            pady=10,
            cursor="hand2",
        )
        unlock_button.pack(pady=16)

        allowed_widgets = {overlay, container, entry, unlock_button}

        def swallow_non_unlock_input(event: Any) -> str:
            widget = getattr(event, "widget", None)
            if widget in allowed_widgets:
                return ""
            try:
                entry.focus_force()
            except Exception:
                pass
            return "break"

        for sequence in (
            "<Button>",
            "<ButtonRelease>",
            "<Tab>",
            "<Alt-Tab>",
            "<Control-Escape>",
        ):
            overlay.bind_all(sequence, swallow_non_unlock_input, add="+")

        def check_admin_unlock() -> None:
            if agent_state.get("force_unlock", False):
                agent_state["force_unlock"] = False
                close_overlay()
                return
            if not agent_state.get("is_locked", False):
                close_overlay()
                return
            overlay.after(5000, check_admin_unlock)

        overlay.after(5000, check_admin_unlock)

        def keep_foreground() -> None:
            if not agent_state.get("is_locked", False):
                return
            try:
                force_cover_desktop()
                set_windows_shell_visibility(False)
                overlay.attributes("-topmost", True)
                overlay.lift()
                entry.focus_force()
            except Exception:
                pass
            overlay.after(1500, keep_foreground)

        keep_foreground()

        if IS_DEV and ALLOW_DEV_ESCAPE:
            escape_count = [0]
            escape_timer = [None]

            def reset_escape_count() -> None:
                escape_count[0] = 0
                escape_timer[0] = None

            def on_escape(_event: Any) -> None:
                escape_count[0] += 1
                if escape_count[0] >= 3:
                    print("[Agent][DEV] Emergency escape triggered")
                    agent_state["is_locked"] = False
                    agent_state["unlock_code"] = None
                    agent_state["force_unlock"] = False
                    close_overlay()
                    return

                remaining = 3 - escape_count[0]
                print(
                    f"[Agent][DEV] Press Escape {remaining} more times to force unlock"
                )
                if escape_timer[0]:
                    overlay.after_cancel(escape_timer[0])
                escape_timer[0] = overlay.after(2000, reset_escape_count)

            overlay.bind("<Escape>", on_escape)
            overlay.focus_set()

        overlay.bind("<Alt-F4>", lambda _event: "break")
        overlay.protocol("WM_DELETE_WINDOW", lambda: None)
        overlay.mainloop()

    threading.Thread(target=_show, daemon=True, name="agent-lock-overlay").start()


def show_alert_window(message: str, severity: str) -> None:
    colors = {
        "info": {"bg": "#13263f", "fg": "#4f8ef7"},
        "warning": {"bg": "#3a2a00", "fg": "#f59e0b"},
        "critical": {"bg": "#3a0000", "fg": "#ef4444"},
    }
    theme = colors.get(severity, colors["warning"])

    def _show() -> None:
        try:
            import tkinter as tk
        except Exception as exc:
            print(f"[Agent] Alert window unavailable: {exc}")
            return

        alert = tk.Tk()
        alert.title("AdminView Alert")
        alert.configure(bg=theme["bg"])
        alert.geometry("560x240")
        alert.attributes("-topmost", True)
        try:
            alert.eval("tk::PlaceWindow . center")
        except Exception:
            pass

        tk.Label(
            alert,
            text="AdminView Security Alert",
            font=("Arial", 16, "bold"),
            bg=theme["bg"],
            fg=theme["fg"],
        ).pack(pady=(24, 12))

        tk.Label(
            alert,
            text=message,
            font=("Arial", 12),
            bg=theme["bg"],
            fg="#ffffff",
            wraplength=480,
            justify="center",
        ).pack(padx=24, pady=(0, 20))

        tk.Button(
            alert,
            text="Acknowledge",
            command=alert.destroy,
            font=("Arial", 11, "bold"),
            bg=theme["fg"],
            fg="#ffffff",
            relief="flat",
            padx=20,
            pady=8,
            cursor="hand2",
        ).pack()

        alert.after(60000, alert.destroy)
        alert.mainloop()

    threading.Thread(target=_show, daemon=True, name="agent-alert-window").start()


def show_shutdown_window(reason: str, delay: int, execute_shutdown: bool) -> None:
    def _show() -> None:
        try:
            import tkinter as tk
        except Exception as exc:
            print(f"[Agent] Shutdown window unavailable: {exc}")
            return

        countdown_win = tk.Tk()
        countdown_win.title("System Shutdown")
        countdown_win.configure(bg="#0a0a0f")
        countdown_win.geometry("500x260")
        countdown_win.attributes("-topmost", True)
        try:
            countdown_win.eval("tk::PlaceWindow . center")
        except Exception:
            pass

        tk.Label(
            countdown_win,
            text="System Shutdown Initiated",
            font=("Arial", 18, "bold"),
            bg="#0a0a0f",
            fg="#ef4444",
        ).pack(pady=(28, 10))

        tk.Label(
            countdown_win,
            text=f"Reason: {reason}",
            font=("Arial", 11),
            bg="#0a0a0f",
            fg="#a0a0b8",
            wraplength=420,
            justify="center",
        ).pack(pady=(0, 18))

        status_text = "PC will power off when the countdown reaches zero."
        if not execute_shutdown:
            status_text = "Development mode is active. Countdown is simulated only."
        tk.Label(
            countdown_win,
            text=status_text,
            font=("Arial", 11),
            bg="#0a0a0f",
            fg="#a0a0b8",
            wraplength=420,
            justify="center",
        ).pack(pady=(0, 14))

        remaining = [max(1, int(delay))]
        count_label = tk.Label(
            countdown_win,
            text=f"Shutting down in {remaining[0]} seconds...",
            font=("Arial", 14, "bold"),
            bg="#0a0a0f",
            fg="#ffffff",
        )
        count_label.pack()

        def tick() -> None:
            remaining[0] -= 1
            count_label.config(text=f"Shutting down in {remaining[0]} seconds...")
            if remaining[0] <= 0:
                if execute_shutdown and os.name == "nt":
                    try:
                        subprocess.run(["shutdown", "/s", "/t", "0"], check=True)
                    except Exception as exc:
                        print(f"[Agent] Shutdown execution failed: {exc}")
                countdown_win.destroy()
            else:
                countdown_win.after(1000, tick)

        countdown_win.after(1000, tick)
        countdown_win.mainloop()

    threading.Thread(target=_show, daemon=True, name="agent-shutdown-window").start()


def _resolve_protected_paths(configured_paths: Iterable[str]) -> List[str]:
    paths = [str(path) for path in configured_paths if str(path).strip()]
    if os.name == "nt":
        win_paths = [
            path
            for path in paths
            if (":" in path and "\\" in path) or path.startswith("\\\\")
        ]
        if win_paths:
            return win_paths
        return [r"C:\AdminViewProtected"]
    if sys.platform == "darwin":
        mac_paths = [path for path in paths if path.startswith("/Users/")]
        if mac_paths:
            return mac_paths
        return ["/Users/Shared/AdminViewProtected/"]
    linux_paths = [path for path in paths if path.startswith("/")]
    if linux_paths:
        return linux_paths
    return ["/opt/adminview/protected/"]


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
        self.refresh_token = ""
        self.token_expires_at = 0
        self.device_id = DEVICE_ID
        self.waiting_for_token = not bool(self.token)
        self.last_token_error = ""
        self._load_cache()

    def get_token(self) -> str:
        return self.token or ""

    def has_valid_token(self) -> bool:
        return bool(self.token) and (self.token_expires_at - 30 > int(time.time()))

    def get_device_id(self) -> str:
        return self.device_id or DEVICE_ID

    def set_device_id(self, device_id: str) -> None:
        if device_id:
            self.device_id = device_id

    def login_if_needed(self) -> bool:
        if self.has_valid_token():
            return True
        if self.refresh_token:
            return self.refresh()
        self.waiting_for_token = True
        self.last_token_error = "token_missing"
        return False

    def refresh(self) -> bool:
        try:
            response = requests.post(
                f"{API_BASE}/agent/refresh",
                headers={"Content-Type": "application/json"},
                data=json.dumps({"agent_refresh_token": self.refresh_token}),
                timeout=8,
            )
            if response.status_code != 200:
                self.last_token_error = f"refresh_http_{response.status_code}"
                return False
            payload = response.json()
            token = payload.get("agent_token")
            if not token:
                self.last_token_error = "refresh_token_missing"
                return False
            self.token = token
            self.token_expires_at = int(time.time()) + int(payload.get("expires_in_sec", 900))
            self.waiting_for_token = False
            self.last_token_error = ""
            self._persist_cache()
            return True
        except Exception as exc:
            self.last_token_error = f"refresh_error:{exc}"
            return False

    def invalidate(self) -> None:
        self.token = ""
        self.token_expires_at = 0
        self.waiting_for_token = True
        self.last_token_error = "token_invalidated"

    def set_token(
        self,
        token: str,
        refresh_token: str = "",
        expires_in_sec: int = 900,
        device_id: str = "",
    ) -> None:
        self.token = token or ""
        if refresh_token:
            self.refresh_token = refresh_token
        if device_id:
            self.device_id = device_id
        self.token_expires_at = int(time.time()) + max(60, int(expires_in_sec or 900))
        self.waiting_for_token = not bool(self.token)
        self.last_token_error = ""
        self._persist_cache()

    def status(self) -> Dict[str, Any]:
        return {
            "has_token": bool(self.token),
            "has_valid_token": self.has_valid_token(),
            "has_refresh_token": bool(self.refresh_token),
            "token_expires_at": self.token_expires_at,
            "waiting_for_token": self.waiting_for_token,
            "last_token_error": self.last_token_error,
            "device_id": self.get_device_id(),
        }

    def _persist_cache(self) -> None:
        if not self.token:
            return
        TOKEN_CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
        TOKEN_CACHE_FILE.write_text(
            json.dumps(
                {
                    "token": self.token,
                    "refresh_token": self.refresh_token,
                    "token_expires_at": self.token_expires_at,
                    "device_id": self.get_device_id(),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            ),
            encoding="utf-8",
        )

    def _load_cache(self) -> None:
        if not TOKEN_CACHE_FILE.exists():
            return
        try:
            payload = json.loads(TOKEN_CACHE_FILE.read_text(encoding="utf-8"))
            self.token = payload.get("token", "") or self.token
            self.refresh_token = payload.get("refresh_token", "")
            self.token_expires_at = int(payload.get("token_expires_at", 0) or 0)
            self.device_id = payload.get("device_id", self.device_id)
            self.waiting_for_token = not bool(self.token)
        except Exception:
            return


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


def monitor_browser_connections() -> Dict[str, Any]:
    global _browser_bytes_sent_prev
    if psutil is None:
        return {
            "suspiciousDomainDetected": False,
            "detectedDomains": [],
            "uploadRateKbps": 0.0,
            "exfilRisk": "CLEAR",
            "browserProcessActive": False,
        }

    detected_domains = set()
    browser_process_active = False
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            name = str(proc.info.get("name") or "").lower()
            if name not in BROWSER_PROCESS_NAMES:
                continue
            browser_process_active = True
            for conn in proc.connections(kind="inet"):
                if conn.status != psutil.CONN_ESTABLISHED or not getattr(conn, "raddr", None):
                    continue
                remote_ip = getattr(conn.raddr, "ip", None) or (conn.raddr[0] if isinstance(conn.raddr, tuple) and conn.raddr else None)
                if not remote_ip:
                    continue
                domain = _reverse_dns_cache.get(remote_ip)
                if domain is None:
                    try:
                        domain = socket.getfqdn(remote_ip).lower()
                    except Exception:
                        domain = ""
                    _reverse_dns_cache[remote_ip] = domain
                if any(suspect in domain for suspect in SUSPICIOUS_DOMAINS):
                    detected_domains.add(domain)
        except Exception:
            continue

    bytes_sent_current = 0
    try:
        io_counters = psutil.net_io_counters(pernic=False)
        bytes_sent_current = int(io_counters.bytes_sent)
    except Exception:
        bytes_sent_current = _browser_bytes_sent_prev
    upload_rate_kbps = max(0.0, (bytes_sent_current - _browser_bytes_sent_prev) / max(BATCH_SECONDS, 1) / 1024.0)
    _browser_bytes_sent_prev = bytes_sent_current

    suspicious_detected = bool(detected_domains)
    if suspicious_detected and upload_rate_kbps > 500:
        exfil_risk = "HIGH"
    elif suspicious_detected and upload_rate_kbps > 100:
        exfil_risk = "MEDIUM"
    elif suspicious_detected:
        exfil_risk = "LOW"
    else:
        exfil_risk = "CLEAR"

    return {
        "suspiciousDomainDetected": suspicious_detected,
        "detectedDomains": sorted(detected_domains),
        "uploadRateKbps": round(upload_rate_kbps, 2),
        "exfilRisk": exfil_risk,
        "browserProcessActive": browser_process_active,
    }


class TelemetryClient:
    def __init__(self, auth: AuthClient) -> None:
        self.auth = auth
        self.pending = queue.Queue()
        self.spool_lock = threading.Lock()
        self.session_started_at = time.time()
        self.last_feature_vector: List[float] = []
        self._load_spool()
        self.last_browser_exfil_data = {
            "suspiciousDomainDetected": False,
            "detectedDomains": [],
            "uploadRateKbps": 0.0,
            "exfilRisk": "CLEAR",
            "browserProcessActive": False,
        }
        self.last_head_pose_data = dict(SAFE_HEAD_POSE_DATA)

    def headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.auth.get_token()}",
            "X-Device-Id": self.auth.get_device_id(),
            "Content-Type": "application/json",
        }

    def enqueue(self, event: TelemetryEvent) -> None:
        self.pending.put(event.as_dict())

    def _event_count(self, events: List[Dict[str, Any]], event_type: str) -> int:
        return sum(1 for event in events if event.get("eventType") == event_type)

    def build_feature_vector(
        self,
        events: List[Dict[str, Any]],
        aggregates: Dict[str, Any],
        capabilities: Dict[str, Any],
    ) -> List[float]:
        elapsed_minutes = max((time.time() - self.session_started_at) / 60.0, BATCH_SECONDS / 60.0)
        app_switches = float(aggregates.get("app_switches", self._event_count(events, "app_switch")))
        terminal_events = float(aggregates.get("terminal_opens", self._event_count(events, "terminal_detected")))
        usb_events = float(aggregates.get("usb_events", self._event_count(events, "usb_activity")))
        screenshot_events = float(
            self._event_count(events, "screen_recording_detected")
            + self._event_count(events, "screenshot_capture")
        )
        clipboard_events = float(self._event_count(events, "clipboard_activity"))
        latest_camera = next(
            (event.get("payload", {}) for event in reversed(events) if event.get("eventType") == "camera_risk"),
            {},
        )
        latest_head_pose = latest_camera.get("headPoseData") or {}
        latest_window = next(
            (event.get("payload", {}) for event in reversed(events) if event.get("eventType") == "app_switch"),
            {},
        )
        active_seconds = max(1.0, (elapsed_minutes * 60.0) - float(self._event_count(events, "idle_detected") * BATCH_SECONDS))
        idle_seconds = max(0.0, (elapsed_minutes * 60.0) - active_seconds)
        total_seconds = max(1.0, active_seconds + idle_seconds)

        feature_vector = [
            65.0,  # keystrokes_per_min
            48.0,  # typing_speed_wpm
            0.05,  # backspace_ratio
            0.02,  # special_key_rate
            float(clipboard_events),  # paste_event_count
            float(app_switches / max(elapsed_minutes / 60.0, 1.0 / 60.0)),  # app_switch_freq
            1.0 if terminal_events > 0 else 0.0,  # terminal_open_flag
            float(usb_events),  # usb_insert_events
            float(clipboard_events),  # clipboard_copy_count
            float(app_switches),  # browser_tab_changes
            float(idle_seconds / total_seconds),  # idle_time_ratio
            0.0,  # after_hours_login
            float(elapsed_minutes),  # session_duration_min
            1.0,  # login_frequency
            0.0,  # weekend_flag
            float(latest_camera.get("risk_score", 0.0) or 0.0),  # screen_risk_score
            0.2,  # mood_stress_score
            1.0 if capabilities.get("screen_share_enabled") else 0.0,  # screen_share_flag
            float(latest_window.get("focus_ratio", 0.85) or 0.85),  # window_focus_time
            float(screenshot_events),  # screenshot_event_count
        ]
        self.last_feature_vector = [float(value) for value in feature_vector]
        return self.last_feature_vector

    def flush(self, session_id: str, capabilities: Optional[Dict[str, Any]] = None) -> None:
        if self.pending.empty():
            return

        events: List[Dict[str, Any]] = []
        latest_head_pose_payload: Dict[str, Any] = {}
        while not self.pending.empty() and len(events) < 100:
            events.append(self.pending.get_nowait())

        aggregates = {
            "app_switches": sum(1 for evt in events if evt.get("eventType") == "app_switch"),
            "terminal_opens": sum(1 for evt in events if evt.get("eventType") == "terminal_detected"),
            "usb_events": sum(1 for evt in events if evt.get("eventType") == "usb_activity"),
            "file_hits": sum(1 for evt in events if evt.get("eventType") in ("file_encrypted", "file_indicator")),
            "camera_risk_events": sum(1 for evt in events if evt.get("eventType") == "camera_risk"),
        }
        capability_payload = capabilities or {}
        feature_vector = self.build_feature_vector(events, aggregates, capability_payload)
        metrics = {
            "keystrokes_per_min": float(feature_vector[0] if len(feature_vector) > 0 else 0),
            "typing_speed_wpm": float(feature_vector[1] if len(feature_vector) > 1 else 0),
            "backspace_ratio": float(feature_vector[2] if len(feature_vector) > 2 else 0),
            "special_key_rate": float(feature_vector[3] if len(feature_vector) > 3 else 0),
            "paste_event_count": float(feature_vector[4] if len(feature_vector) > 4 else 0),
            "app_switch_freq": float(feature_vector[5] if len(feature_vector) > 5 else 0),
            "terminal_open_flag": float(feature_vector[6] if len(feature_vector) > 6 else 0),
            "usb_insert_events": float(feature_vector[7] if len(feature_vector) > 7 else 0),
            "clipboard_copy_count": float(feature_vector[8] if len(feature_vector) > 8 else 0),
            "browser_tab_changes": float(feature_vector[9] if len(feature_vector) > 9 else 0),
            "idle_time_ratio": float(feature_vector[10] if len(feature_vector) > 10 else 0),
            "after_hours_login": float(feature_vector[11] if len(feature_vector) > 11 else 0),
            "session_duration_min": float(feature_vector[12] if len(feature_vector) > 12 else 0),
            "login_frequency": float(feature_vector[13] if len(feature_vector) > 13 else 0),
            "weekend_flag": float(feature_vector[14] if len(feature_vector) > 14 else 0),
            "screen_risk_score": float(feature_vector[15] if len(feature_vector) > 15 else 0),
            "mood_stress_score": float(feature_vector[16] if len(feature_vector) > 16 else 0),
            "screen_share_flag": float(feature_vector[17] if len(feature_vector) > 17 else 0),
            "window_focus_time": float(feature_vector[18] if len(feature_vector) > 18 else 0),
            "screenshot_event_count": float(feature_vector[19] if len(feature_vector) > 19 else 0),
        }
        latest_camera = next(
            (event.get("payload", {}) for event in reversed(events) if event.get("eventType") == "camera_risk"),
            {},
        )
        latest_head_pose_payload = latest_camera.get("headPoseData") or {}
        self.last_browser_exfil_data = monitor_browser_connections()
        self.last_head_pose_data = _safe_head_pose_payload(
            **(latest_head_pose_payload if isinstance(latest_head_pose_payload, dict) else {})
        )
        payload = {
            "sessionId": session_id,
            "deviceId": self.auth.get_device_id(),
            "agentIp": get_local_ip(),
            "agentPort": CONTROL_PORT,
            "events": events,
            "capabilities": capability_payload,
            "aggregates": aggregates,
            "metrics": metrics,
            "features": feature_vector,
            "feature_names": [
                "keystrokes_per_min",
                "typing_speed_wpm",
                "backspace_ratio",
                "special_key_rate",
                "paste_event_count",
                "app_switch_freq",
                "terminal_open_flag",
                "usb_insert_events",
                "clipboard_copy_count",
                "browser_tab_changes",
                "idle_time_ratio",
                "after_hours_login",
                "session_duration_min",
                "login_frequency",
                "weekend_flag",
                "screen_risk_score",
                "mood_stress_score",
                "screen_share_flag",
                "window_focus_time",
                "screenshot_event_count",
            ],
            "sessionStartedAt": datetime.fromtimestamp(self.session_started_at, tz=timezone.utc).isoformat(),
            "screen_risk_score": 0.0,
            "mood_stress_score": 0.2,
            "browserExfilData": self.last_browser_exfil_data,
            "headPoseData": self.last_head_pose_data,
        }

        try:
            if not self.auth.login_if_needed():
                self._spool(events)
                return
            agent_resp = requests.post(
                f"{API_BASE}/agent/telemetry",
                headers=self.headers(),
                data=json.dumps(
                    {
                        "sessionId": session_id,
                        "deviceId": self.auth.get_device_id(),
                        "agentIp": get_local_ip(),
                        "agentPort": CONTROL_PORT,
                        "events": events,
                        "capabilities": capability_payload,
                        "aggregates": aggregates,
                    }
                ),
                timeout=8,
            )
            if agent_resp.status_code in (401, 403):
                self.auth.invalidate()
                self._spool(events)
                return
            if agent_resp.status_code >= 300:
                self._spool(events)
                return

            print(
                f"[Agent] Sending behavioral data - "
                f"terminal={metrics['terminal_open_flag']} "
                f"clipboard={metrics['clipboard_copy_count']}"
            )
            tracking_resp = requests.post(
                f"{API_BASE}/tracking/submit",
                headers=self.headers(),
                data=json.dumps(payload),
                timeout=8,
            )
            if tracking_resp.status_code in (401, 403):
                self.auth.invalidate()
                return

            response_data = {}
            try:
                response_data = tracking_resp.json()
            except Exception:
                response_data = {}
            print(f"[Agent] Data queued - eventId={response_data.get('eventId')}")
        except Exception:
            self._spool(events)

    def heartbeat(self, session_id: str) -> None:
        try:
            if not self.auth.login_if_needed():
                return
            payload = {
                "sessionId": session_id,
                "deviceId": self.auth.get_device_id(),
                "agentIp": get_local_ip(),
                "agentPort": CONTROL_PORT,
                "ts": datetime.now(timezone.utc).isoformat(),
            }
            resp = requests.post(
                f"{API_BASE}/agent/heartbeat",
                headers=self.headers(),
                data=json.dumps(payload),
                timeout=5,
            )
            if resp.status_code in (401, 403):
                self.auth.invalidate()
        except Exception:
            return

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
        self.camera_allowed = False
        self.screen_allowed = False
        self.session_active = False
        self.file_monitoring_policy: Dict[str, Any] = {}
        self.last_policy_state = "LOCKED"
        self.last_policy_fetch_ts = ""
        self.last_policy_fetch_error = ""

    def _auth_headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.auth.get_token()}",
            "X-Device-Id": self.auth.get_device_id(),
        }

    def poll_monitoring_status(self) -> None:
        try:
            if not self.auth.login_if_needed():
                self._lockdown("auth_unavailable")
                return
            resp = requests.get(
                f"{API_BASE}/agent/policy",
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
            self.last_policy_fetch_ts = datetime.now(timezone.utc).isoformat()
            self.last_policy_fetch_error = ""
            self.session_active = bool(data.get("session_active", False))
            self.consent_active = bool(data.get("consentEnabled", data.get("consent")))
            self.monitoring_active = bool(data.get("tracking_active", False))
            scopes = data.get("scopes") or {}
            self.camera_allowed = bool(scopes.get("webcam", data.get("require_camera", False)))
            self.screen_allowed = bool(scopes.get("screenshots", True))
            self.file_monitoring_policy = data.get("file_monitoring") or {}
            self.session_id = data.get("sessionId") or self.session_id

            if self.session_active and self.consent_active and self.monitoring_active:
                self._unlock()
            else:
                self._lockdown("monitoring_inactive")
        except Exception:
            self.last_policy_fetch_ts = datetime.now(timezone.utc).isoformat()
            self.last_policy_fetch_error = "monitoring_poll_error"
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
        self.previous_processes: set[str] = set()
        self.previous_pids: set[int] = set()
        self.last_foreground = ""
        self.app_switch_count = 0
        self._terminalReportedThisSession = False

    def emit_process_event(
        self,
        process_name: str,
        event_type: str = "process_start",
        pid: Optional[int] = None,
        cmdline: Any = None,
        parent_name: str = "",
    ) -> None:
        name = (process_name or "").lower()
        employee_key = self.telemetry.auth.get_device_id() or DEVICE_ID
        command_preview = extract_command_preview(process_name, cmdline)
        command_fingerprint = sha256(command_preview)[:24] if command_preview else ""
        command_info = classify_terminal_command(command_preview)
        payload = {
            "process_name": process_name,
            "risk_level": "low",
            "event": event_type,
            "pid": int(pid or 0),
            "parent_process": parent_name,
        }
        if command_preview:
            payload.update(
                {
                    "command_preview": command_preview,
                    "command_hash": command_fingerprint,
                    "command_risk": command_info["risk_level"],
                    "matched_rules": [match["code"] for match in command_info["matches"]],
                }
            )

        if name in TERMINAL_NAMES:
            payload["risk_level"] = "high"
            if not self._terminalReportedThisSession:
                if not should_report_terminal(employee_key):
                    return
                self._terminalReportedThisSession = True
                self.telemetry.enqueue(TelemetryEvent("terminal_detected", payload))

        is_command_process = (
            name in COMMAND_PROCESS_NAMES
            or (parent_name or "").lower() in TERMINAL_NAMES
            or bool(command_preview)
        )
        if is_command_process and command_preview and should_report_terminal_command(employee_key, command_fingerprint):
            blocked = False
            if command_info["should_block"] and event_type == "process_start":
                blocked = terminate_process_by_pid(pid)
            payload["blocked"] = blocked
            payload["risk_level"] = command_info["risk_level"]
            event_name = "terminal_command_blocked" if blocked else "terminal_command_detected"
            self.telemetry.enqueue(TelemetryEvent(event_name, payload))
            if blocked:
                return

        if name in TERMINAL_NAMES:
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

    def poll_processes(self) -> None:
        if psutil is None:
            self.emit_process_event("explorer.exe", event_type="heartbeat")
            return

        current = set()
        current_pids: set[int] = set()
        try:
            for proc in psutil.process_iter(["pid", "name", "cmdline", "ppid"]):
                name = (proc.info.get("name") or "").strip()
                if not name:
                    continue
                pid = int(proc.info.get("pid") or 0)
                if pid:
                    current_pids.add(pid)
                lower = name.lower()
                current.add(lower)
                parent_name = ""
                ppid = int(proc.info.get("ppid") or 0)
                if ppid:
                    try:
                        parent_name = str(psutil.Process(ppid).name() or "").lower()
                    except Exception:
                        parent_name = ""
                if pid and pid not in self.previous_pids:
                    self.emit_process_event(
                        name,
                        event_type="process_start",
                        pid=pid,
                        cmdline=proc.info.get("cmdline") or [],
                        parent_name=parent_name,
                    )
                elif lower not in self.previous_processes:
                    self.emit_process_event(name, event_type="process_start", parent_name=parent_name)
            for proc_name in sorted(self.previous_processes - current):
                self.emit_process_event(proc_name, event_type="process_stop")
            self.previous_processes = current
            self.previous_pids = current_pids
        except Exception:
            return

    def poll_foreground_app(self) -> None:
        if psutil is None:
            return
        try:
            candidates = [
                proc.info.get("name", "")
                for proc in psutil.process_iter(["name", "cpu_percent"])
                if (proc.info.get("cpu_percent") or 0) > 0
            ]
            if not candidates:
                return
            active = str(candidates[0]).lower()
            if active and active != self.last_foreground:
                if self.last_foreground in TERMINAL_NAMES and active not in TERMINAL_NAMES:
                    self._terminalReportedThisSession = False

                self.app_switch_count += 1
                self.telemetry.enqueue(
                    TelemetryEvent(
                        "app_switch",
                        {
                            "from": self.last_foreground or "unknown",
                            "to": active,
                            "app_switch_count": self.app_switch_count,
                            "risk_level": "low",
                        },
                    )
                )
                if active in TERMINAL_NAMES and not self._terminalReportedThisSession:
                    employee_key = self.telemetry.auth.get_device_id() or DEVICE_ID
                    if not should_report_terminal(employee_key):
                        self.last_foreground = active
                        return
                    self._terminalReportedThisSession = True
                    self.telemetry.enqueue(
                        TelemetryEvent(
                            "terminal_detected",
                            {
                                "process_name": active,
                                "risk_level": "high",
                                "event": "foreground_terminal_detected",
                            },
                        )
                    )
                self.last_foreground = active
        except Exception:
            return


class ProtectedDirectoryWatcher:
    def __init__(self, encryption: EncryptionEngine, telemetry: TelemetryClient) -> None:
        self.encryption = encryption
        self.telemetry = telemetry

    def scan_and_encrypt(self) -> None:
        for protected in self.encryption.protected_paths:
            try:
                if not protected.exists():
                    protected.mkdir(parents=True, exist_ok=True)
            except (PermissionError, FileNotFoundError):
                self.telemetry.enqueue(
                    TelemetryEvent(
                        "file_monitor_path_unavailable",
                        {
                            "path": str(protected),
                            "reason": "permission_denied_or_missing_parent",
                            "risk_level": "low",
                        },
                    )
                )
                continue

            try:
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
            except PermissionError:
                self.telemetry.enqueue(
                    TelemetryEvent(
                        "file_monitor_path_unavailable",
                        {
                            "path": str(protected),
                            "reason": "permission_denied_during_scan",
                            "risk_level": "low",
                        },
                    )
                )


class FileActivityMonitor:
    def __init__(self, telemetry: TelemetryClient) -> None:
        self.telemetry = telemetry
        self.enabled = False
        self.poll_interval_sec = 5
        self.watched_paths: List[Path] = []
        self.sensitive_keywords: List[str] = []
        self.suspicious_extensions: set[str] = set()
        self._last_poll_ts = 0.0
        self._open_handles: Dict[str, Dict[str, Any]] = {}

    def configure(self, policy: Optional[Dict[str, Any]] = None, enabled: bool = False) -> None:
        policy = policy or {}
        self.enabled = bool(enabled) and psutil is not None
        self.poll_interval_sec = max(2, int(policy.get("poll_interval_sec") or 5))
        self.sensitive_keywords = [
            str(keyword).strip().lower()
            for keyword in (policy.get("sensitive_keywords") or [])
            if str(keyword).strip()
        ]
        self.suspicious_extensions = {
            str(ext).strip().lower()
            for ext in (policy.get("suspicious_extensions") or [])
            if str(ext).strip()
        }
        self.watched_paths = []
        for raw_path in policy.get("watched_paths") or []:
            expanded = os.path.expandvars(str(raw_path).strip())
            if not expanded:
                continue
            self.watched_paths.append(Path(expanded))
        if not self.enabled:
            self._open_handles = {}

    def poll(self) -> None:
        if not self.enabled or psutil is None:
            return
        now = time.time()
        if now - self._last_poll_ts < self.poll_interval_sec:
            return
        self._last_poll_ts = now

        current_handles: Dict[str, Dict[str, Any]] = {}
        for process in psutil.process_iter(["pid", "name"]):
            try:
                process_name = str(process.info.get("name") or "unknown").strip() or "unknown"
                for file_info in process.open_files() or []:
                    metadata = self._build_metadata(file_info.path, process_name)
                    if not metadata:
                        continue
                    key = f"{process.info.get('pid')}:{str(file_info.path).lower()}"
                    previous = self._open_handles.get(key)
                    current_handles[key] = metadata
                    if previous is None:
                        self._emit("file_opened", metadata)
                    elif previous.get("mtime") != metadata.get("mtime") or previous.get("size_bytes") != metadata.get("size_bytes"):
                        self._emit("file_modified", metadata)
            except Exception:
                continue

        for key, previous in self._open_handles.items():
            if key not in current_handles:
                self._emit("file_closed", previous)

        self._open_handles = current_handles

    def _build_metadata(self, raw_path: str, process_name: str) -> Optional[Dict[str, Any]]:
        if not raw_path:
            return None
        file_path = Path(raw_path)
        normalized = str(file_path).lower()
        if self.watched_paths:
            matches_root = False
            for root in self.watched_paths:
                try:
                    if normalized.startswith(str(root).lower()):
                        matches_root = True
                        break
                except Exception:
                    continue
            if not matches_root:
                return None

        file_name = file_path.name or "unknown"
        extension = (file_path.suffix or "unknown").lower()
        lower_name = file_name.lower()
        matched_keyword = next((keyword for keyword in self.sensitive_keywords if keyword in lower_name), "")
        sensitive_match = bool(matched_keyword)
        suspicious_extension = extension in self.suspicious_extensions
        directory_class = self._directory_class(normalized)
        try:
            stat = file_path.stat()
            size_bytes = int(stat.st_size)
            mtime = int(stat.st_mtime)
        except Exception:
            size_bytes = 0
            mtime = 0

        reasons = []
        if sensitive_match:
            reasons.append("sensitive_keyword")
        if suspicious_extension:
            reasons.append("suspicious_extension")
        if directory_class in {"desktop", "downloads"}:
            reasons.append("high_visibility_directory")

        suspicious_activity = bool(sensitive_match or suspicious_extension)
        return {
            "file_name": file_name,
            "file_extension": extension,
            "path_hash": hashlib.sha256(str(file_path).encode("utf-8", errors="ignore")).hexdigest(),
            "directory_class": directory_class,
            "process_name": process_name,
            "sensitive_match": sensitive_match,
            "matched_keyword": matched_keyword,
            "suspicious_activity": suspicious_activity,
            "suspicious_reasons": reasons,
            "size_bucket": EncryptionEngine._size_bucket(size_bytes),
            "size_bytes": size_bytes,
            "mtime": mtime,
            "risk_level": "high" if sensitive_match else "medium" if suspicious_extension else "low",
        }

    def _emit(self, event_type: str, metadata: Dict[str, Any]) -> None:
        self.telemetry.enqueue(
            TelemetryEvent(
                event_type,
                {
                    "operation": event_type.replace("file_", ""),
                    **metadata,
                },
            )
        )

    @staticmethod
    def _directory_class(path_value: str) -> str:
        normalized = path_value.replace("/", "\\").lower()
        if "\\desktop\\" in normalized:
            return "desktop"
        if "\\downloads\\" in normalized:
            return "downloads"
        if "\\documents\\" in normalized:
            return "documents"
        if normalized.startswith("\\\\"):
            return "network"
        return "workspace"


class CameraRiskMonitor:
    def __init__(self, telemetry: TelemetryClient) -> None:
        self.telemetry = telemetry
        self.enabled = False
        self.permission_denied = False
        self.camera_in_use = False
        self.last_error = ""
        self.next_retry_ts = 0.0
        self.retry_delay_sec = max(5, CAMERA_RETRY_BASE_SEC)
        self.capture = None
        self.face_cascade = None
        self.face_mesh = None
        self.head_down_start_time: Optional[float] = None
        self.head_down_duration_seconds = 0.0
        if cv2 is not None:
            try:
                if hasattr(cv2, "utils") and hasattr(cv2.utils, "logging"):
                    cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)
            except Exception:
                pass
            try:
                cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
                self.face_cascade = cv2.CascadeClassifier(cascade_path)
            except Exception:
                self.face_cascade = None
        if mp is not None:
            try:
                self.face_mesh = mp.solutions.face_mesh.FaceMesh(
                    static_image_mode=False,
                    max_num_faces=1,
                    refine_landmarks=True,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5,
                )
            except Exception:
                self.face_mesh = None

    def start(self) -> None:
        if not CAMERA_ENABLED_DEFAULT or cv2 is None or self.enabled:
            return
        if self.face_mesh is None and mp is not None:
            try:
                self.face_mesh = mp.solutions.face_mesh.FaceMesh(
                    static_image_mode=False,
                    max_num_faces=1,
                    refine_landmarks=True,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5,
                )
            except Exception:
                self.face_mesh = None
        now = time.time()
        if now < self.next_retry_ts:
            return
        self.permission_denied = False
        self.camera_in_use = False
        self.last_error = ""
        opened = False
        attempts = [(0, None), (1, None)]
        if os.name == "nt":
            attempts.extend([(0, cv2.CAP_DSHOW), (1, cv2.CAP_DSHOW)])
        for index, backend in attempts:
            cap = None
            try:
                cap = cv2.VideoCapture(index) if backend is None else cv2.VideoCapture(index, backend)
                if cap and cap.isOpened():
                    self.capture = cap
                    opened = True
                    break
                if cap is not None:
                    cap.release()
            except Exception as exc:
                self.last_error = str(exc)
                if cap is not None:
                    try:
                        cap.release()
                    except Exception:
                        pass
        self.enabled = opened
        if not opened:
            self.permission_denied = True
            self.camera_in_use = True
            self.next_retry_ts = now + self.retry_delay_sec
            self.retry_delay_sec = min(CAMERA_RETRY_MAX_SEC, self.retry_delay_sec * 2)
        else:
            self.next_retry_ts = 0.0
            self.retry_delay_sec = max(5, CAMERA_RETRY_BASE_SEC)

    def stop(self) -> None:
        self.enabled = False
        self.head_down_start_time = None
        self.head_down_duration_seconds = 0.0
        if self.capture is not None:
            try:
                self.capture.release()
            except Exception:
                pass
        self.capture = None
        if self.face_mesh is not None:
            try:
                self.face_mesh.close()
            except Exception:
                pass
            self.face_mesh = None

    def analyze_head_pose(self, frame: Any) -> Dict[str, Any]:
        try:
            if cv2 is None or self.face_mesh is None or np is None or frame is None:
                return _safe_head_pose_payload()

            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = self.face_mesh.process(rgb_frame)
            if not results.multi_face_landmarks:
                return _safe_head_pose_payload(gazeScore=0.0)

            landmarks = results.multi_face_landmarks[0].landmark
            forehead_y = float(landmarks[10].y)
            chin_y = float(landmarks[152].y)
            nose_y = float(landmarks[1].y)

            face_height = chin_y - forehead_y
            if face_height <= 1e-6:
                return _safe_head_pose_payload(gazeScore=0.0)

            nose_position_ratio = (nose_y - forehead_y) / face_height
            pitch_offset = nose_position_ratio - 0.5
            pitch_angle_degrees = float(pitch_offset * 90.0)

            left_eye_height = float(landmarks[145].y - landmarks[159].y)
            right_eye_height = float(landmarks[374].y - landmarks[386].y)
            left_iris_ratio = float(
                (landmarks[468].y - landmarks[159].y) / (left_eye_height + 1e-6)
            )
            right_iris_ratio = float(
                (landmarks[473].y - landmarks[386].y) / (right_eye_height + 1e-6)
            )
            avg_iris_ratio = (left_iris_ratio + right_iris_ratio) / 2.0
            gaze_score = float(np.clip(avg_iris_ratio, 0.0, 1.0))
            eyes_looking_down = avg_iris_ratio > 0.65
            head_down = pitch_angle_degrees > 15.0

            if head_down:
                posture_label = "HEAD_DOWN"
            elif pitch_angle_degrees < -15.0:
                posture_label = "HEAD_UP"
            else:
                posture_label = "NEUTRAL"

            return _safe_head_pose_payload(
                headDown=bool(head_down),
                eyesLookingDown=bool(eyes_looking_down),
                pitchAngleDegrees=round(pitch_angle_degrees, 2),
                gazeScore=round(gaze_score, 3),
                postureLabel=posture_label,
            )
        except Exception:
            return _safe_head_pose_payload()

    def capabilities(self) -> Dict[str, Any]:
        if self.enabled:
            reason = "camera_active"
        elif self.permission_denied:
            reason = "permission_denied_or_unavailable"
        elif self.camera_in_use:
            reason = "camera_busy"
        elif self.last_error:
            reason = self.last_error
        else:
            reason = "camera_inactive"
        return {
            "camera_available": cv2 is not None,
            "camera_enabled": self.enabled,
            "camera_permission_denied": self.permission_denied,
            "camera_in_use": self.camera_in_use,
            "phone_detection_mode": "heuristic",
            "head_pose_mode": "mediapipe" if self.face_mesh is not None else "disabled",
            "biometric_identity": False,
            "last_camera_error": self.last_error,
            "camera_status_reason": reason,
            "camera_status_detail": self.last_error or reason,
            "camera_next_retry_sec": max(0, int(self.next_retry_ts - time.time())),
        }

    def poll(self) -> None:
        if not self.enabled or self.capture is None or cv2 is None:
            return
        ok, frame = self.capture.read()
        if not ok or frame is None:
            return
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = []
        if self.face_cascade is not None:
            faces = self.face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4)
        face_count = len(faces) if faces is not None else 0
        head_pose = {"yaw": 0.0, "pitch": 0.0, "roll": 0.0}
        eye_gaze = "center"
        phone_detected = False
        phone_confidence = 0.0
        if face_count > 0:
            h, w = gray.shape
            x, y, fw, fh = faces[0]
            center_x = x + (fw / 2)
            center_y = y + (fh / 2)
            yaw = ((center_x / max(1, w)) - 0.5) * 60.0
            pitch = ((center_y / max(1, h)) - 0.5) * 40.0
            head_pose = {"yaw": round(yaw, 2), "pitch": round(pitch, 2), "roll": 0.0}
            if yaw < -8:
                eye_gaze = "left"
            elif yaw > 8:
                eye_gaze = "right"
            else:
                eye_gaze = "center"
            # Heuristic-only phone-like object signal: dark rectangle area near lower frame.
            roi = gray[int(h * 0.55) : h, int(w * 0.2) : int(w * 0.8)]
            if roi.size > 0:
                edges = cv2.Canny(roi, 50, 150)
                rect_density = float(edges.mean()) / 255.0
                phone_confidence = max(0.0, min(1.0, rect_density * 1.4))
                phone_detected = phone_confidence > 0.35

        head_pose_data = self.analyze_head_pose(frame)
        if bool(head_pose_data.get("headDown")):
            if self.head_down_start_time is None:
                self.head_down_start_time = time.time()
            self.head_down_duration_seconds = max(
                0.0, time.time() - self.head_down_start_time
            )
        else:
            self.head_down_start_time = None
            self.head_down_duration_seconds = 0.0
        head_pose_data["sustainedHeadDownSeconds"] = round(
            self.head_down_duration_seconds, 2
        )

        motion_level = float(cv2.Laplacian(gray, cv2.CV_64F).var()) / 1000.0
        self.telemetry.enqueue(
            TelemetryEvent(
                "camera_risk",
                {
                    "face_count": int(face_count),
                    "phone_detected": bool(phone_detected),
                    "phone_confidence": round(phone_confidence, 3),
                    "head_pose": head_pose,
                    "eye_gaze_direction": eye_gaze,
                    "headPoseData": head_pose_data,
                    "motion_level": round(max(0.0, motion_level), 4),
                    "risk_level": "medium" if phone_detected else "low",
                },
            )
        )


class DesktopSecurityAgent:
    def __init__(self) -> None:
        cfg = ConfigLoader.load()
        protected_paths = _resolve_protected_paths(
            cfg.get("protected_paths", [r"C:\\AdminViewProtected\\"])
        )
        self.auth = AuthClient()
        self.encryption = EncryptionEngine(protected_paths)
        self.telemetry = TelemetryClient(self.auth)
        self.policy = PolicyEngine(self.encryption, self.telemetry, self.auth)
        self.proc_monitor = ProcessMonitor(self.telemetry)
        self.watcher = ProtectedDirectoryWatcher(self.encryption, self.telemetry)
        self.file_monitor = FileActivityMonitor(self.telemetry)
        self.camera = CameraRiskMonitor(self.telemetry)
        self.running = False
        self.capture_active = self.auth.has_valid_token()
        self.last_start_ts = ""
        self._bootstrap_server: Optional[http.server.HTTPServer] = None
        self._bootstrap_thread: Optional[threading.Thread] = None

    def perform_action(self, action: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        payload = payload or {}
        system_actions_enabled = (
            os.getenv("AGENT_ENABLE_SYSTEM_ACTIONS", "false").lower() == "true"
        )
        if action == "alert":
            message = str(payload.get("message") or "Security alert from AdminView").strip()
            severity = str(payload.get("severity") or "warning").lower()
            show_alert_window(message, severity)
            return {
                "success": True,
                "action": action,
                "message": message,
                "delivered": True,
                "severity": severity,
            }

        if action == "unlock":
            agent_state["is_locked"] = False
            agent_state["unlock_code"] = None
            agent_state["force_unlock"] = True
            PersistenceManager.clear_lock_state(get_employee_identifier(self.auth))
            overlay_process = agent_state.get("overlay_process")
            if overlay_process and overlay_process.poll() is None:
                try:
                    overlay_process.terminate()
                except Exception:
                    pass
            print("[Agent] Unlock command received from admin")
            return {
                "success": True,
                "action": action,
                "status": "unlocked",
            }

        if action == "lock":
            unlock_code = str(payload.get("unlockCode") or "").strip()
            lock_reason = str(payload.get("lockReason") or "Security policy violation").strip()
            session_id = str(payload.get("sessionId") or self.policy.session_id or "")
            employee_id = str(payload.get("employeeId") or get_employee_identifier(self.auth) or DEVICE_ID)
            agent_state["unlock_code"] = unlock_code or None
            agent_state["lock_reason"] = lock_reason
            agent_state["is_locked"] = True
            agent_state["force_unlock"] = False
            PersistenceManager.save_lock_state(
                employee_id=employee_id,
                session_id=session_id,
                reason=lock_reason,
                backend_url=BACKEND_URL,
                agent_secret=AGENT_SECRET,
                dev_mode=SHOW_DEV_UNLOCK_CODE,
                unlock_code=unlock_code if SHOW_DEV_UNLOCK_CODE else "",
            )
            _spawn_overlay(
                employee_id=employee_id,
                reason=lock_reason,
                session_id=session_id,
                unlock_code=unlock_code if SHOW_DEV_UNLOCK_CODE else "",
            )

            if os.name == "nt":
                if not IS_DEV and system_actions_enabled:
                    import ctypes

                    locked = bool(ctypes.windll.user32.LockWorkStation())
                    if not locked:
                        raise RuntimeError("LockWorkStation returned false")
                elif IS_DEV:
                    print("[Agent][DEV] Skipping Windows LockWorkStation - dev mode")
                    if SHOW_DEV_UNLOCK_CODE:
                        print(f"[Agent][DEV] Unlock code: {unlock_code}")
                return {
                    "success": True,
                    "action": action,
                    "locked": True,
                    "dryRun": not system_actions_enabled,
                    "sessionId": session_id,
                }
            raise RuntimeError("Lock is only supported on Windows")

        if action == "shutdown":
            reason = str(payload.get("reason") or "Administrative shutdown").strip()
            delay = max(5, int(payload.get("delaySeconds") or 30))
            show_shutdown_window(reason, delay, system_actions_enabled)
            if os.name == "nt":
                return {
                    "success": True,
                    "action": action,
                    "scheduled": True,
                    "delaySeconds": delay,
                    "dryRun": not system_actions_enabled,
                }
            raise RuntimeError("Shutdown is only supported on Windows")

        raise RuntimeError(f"Unsupported action: {action}")

    def run(self) -> None:
        self.running = True
        self.start_bootstrap_listener()
        next_monitoring_poll = 0.0
        next_encrypt_scan = 0.0
        next_process_heartbeat = 0.0
        next_agent_heartbeat = 0.0
        next_camera_poll = 0.0
        next_file_monitor_poll = 0.0

        while self.running:
            now = time.time()

            if not self.capture_active and self.auth.has_valid_token():
                self.capture_active = True

            if now >= next_monitoring_poll:
                self.policy.poll_monitoring_status()
                if (
                    CAMERA_IN_AGENT
                    and self.policy.consent_active
                    and self.policy.camera_allowed
                    and self.capture_active
                ):
                    self.camera.start()
                else:
                    self.camera.stop()
                self.file_monitor.configure(
                    self.policy.file_monitoring_policy,
                    enabled=(
                        self.policy.consent_active
                        and self.policy.monitoring_active
                        and self.policy.session_active
                    ),
                )
                next_monitoring_poll = now + MONITORING_POLL_SEC

            if now >= next_encrypt_scan:
                if self.policy.last_policy_state == "UNLOCKED":
                    self.watcher.scan_and_encrypt()
                next_encrypt_scan = now + 3

            if now >= next_process_heartbeat:
                self.proc_monitor.poll_processes()
                self.proc_monitor.poll_foreground_app()
                next_process_heartbeat = now + 10

            if now >= next_agent_heartbeat:
                if self.capture_active:
                    self.telemetry.heartbeat(self.policy.session_id)
                next_agent_heartbeat = now + 10

            if now >= next_camera_poll:
                if (
                    CAMERA_IN_AGENT
                    and self.capture_active
                    and self.policy.consent_active
                    and self.policy.camera_allowed
                ):
                    self.camera.poll()
                next_camera_poll = now + max(0.3, 1.0 / max(0.5, CAMERA_FPS))

            if now >= next_file_monitor_poll:
                self.file_monitor.poll()
                next_file_monitor_poll = now + 1

            self.telemetry.flush(
                self.policy.session_id,
                capabilities={
                    "process_monitoring": psutil is not None,
                    "foreground_app": psutil is not None,
                    "usb_detection": False,
                    **self.camera.capabilities(),
                },
            )
            time.sleep(0.2)

    def stop(self) -> None:
        self.running = False
        self.capture_active = False
        self.camera.stop()
        if self._bootstrap_server:
            self._bootstrap_server.shutdown()
            self._bootstrap_server.server_close()
            self._bootstrap_server = None
        self.policy._lockdown("agent_shutdown")
        self.telemetry.flush(
            self.policy.session_id,
            capabilities={
                "process_monitoring": psutil is not None,
                "foreground_app": psutil is not None,
                "usb_detection": False,
                **self.camera.capabilities(),
            },
        )

    def start_bootstrap_listener(self) -> None:
        port = CONTROL_PORT
        auth = self.auth
        agent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def _finish_json(
                self,
                status_code: int,
                payload: Dict[str, Any],
            ) -> None:
                body = json.dumps(payload).encode("utf-8")
                try:
                    self.send_response(status_code)
                    self._cors()
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
                    return

            def _cors(self) -> None:
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")

            def do_OPTIONS(self) -> None:
                try:
                    self.send_response(204)
                    self._cors()
                    self.end_headers()
                except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
                    return

            def do_GET(self) -> None:  # noqa: N802
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path != "/status":
                    self._finish_json(404, {"error": "Not found"})
                    return
                camera_cap = agent.camera.capabilities()
                if not CAMERA_IN_AGENT:
                    camera_cap["camera_enabled"] = False
                self._finish_json(
                    200,
                    {
                        "success": True,
                        "running": agent.running,
                        "capture_active": agent.capture_active,
                        "consent_active": agent.policy.consent_active,
                        "camera_allowed": agent.policy.camera_allowed,
                        "screen_allowed": agent.policy.screen_allowed,
                        "camera": {
                            **camera_cap,
                            "camera_managed_by": "agent" if CAMERA_IN_AGENT else "camera-service",
                        },
                        "auth": auth.status(),
                        "session_id": agent.policy.session_id,
                        "lock_state": agent.policy.last_policy_state,
                        "overlay_locked": agent_state.get("is_locked", False),
                        "overlay_force_unlock": agent_state.get("force_unlock", False),
                        "persisted_lock_state": PersistenceManager.get_lock_state(),
                        "last_start_ts": agent.last_start_ts,
                        "last_policy_fetch_ts": agent.policy.last_policy_fetch_ts,
                        "last_policy_fetch_error": agent.policy.last_policy_fetch_error,
                        "policy": {
                            "deviceId_used": auth.get_device_id(),
                            "consent_active": agent.policy.consent_active,
                            "camera_allowed": agent.policy.camera_allowed,
                            "screen_allowed": agent.policy.screen_allowed,
                        },
                    },
                )

            def do_POST(self) -> None:  # noqa: N802
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path not in (
                    "/bootstrap",
                    "/start",
                    "/stop",
                    "/action/lock",
                    "/action/unlock",
                    "/action/shutdown",
                    "/action/alert",
                ):
                    self._finish_json(404, {"error": "Not found"})
                    return
                try:
                    if parsed.path == "/stop":
                        agent.capture_active = False
                        agent.camera.stop()
                        auth.invalidate()
                        self._finish_json(200, {"success": True, "state": "stopped"})
                        return

                    if parsed.path.startswith("/action/"):
                        length = int(self.headers.get("Content-Length", "0"))
                        body = self.rfile.read(length) if length > 0 else b"{}"
                        payload = json.loads(body.decode("utf-8", errors="ignore"))
                        action = parsed.path.split("/")[-1]
                        if self.headers.get("X-Agent-Secret") != AGENT_SECRET:
                            self._finish_json(401, {"error": "Unauthorized"})
                            return
                        result = agent.perform_action(action, payload)
                        self._finish_json(200, result)
                        return

                    length = int(self.headers.get("Content-Length", "0"))
                    body = self.rfile.read(length) if length > 0 else b"{}"
                    payload = json.loads(body.decode("utf-8", errors="ignore"))
                    token = payload.get("agent_token") or payload.get("token", "")
                    refresh_token = payload.get("agent_refresh_token", "")
                    expires_in_sec = int(payload.get("expires_in_sec") or 900)
                    start_device_id = payload.get("deviceId") or payload.get("device_id") or ""
                    if not token:
                        self._finish_json(400, {"success": False, "message": "token required"})
                        return
                    if auth.get_token() == token and agent.capture_active:
                        self._finish_json(
                            200,
                            {"success": True, "state": "started", "duplicate": True},
                        )
                        return
                    if start_device_id:
                        auth.set_device_id(start_device_id)
                    auth.set_token(
                        token,
                        refresh_token=refresh_token,
                        expires_in_sec=expires_in_sec,
                        device_id=start_device_id,
                    )
                    agent.capture_active = True
                    agent.last_start_ts = datetime.now(timezone.utc).isoformat()
                    agent.policy.poll_monitoring_status()
                    if agent.policy.consent_active and agent.policy.monitoring_active:
                        agent.capture_active = True
                    else:
                        agent.capture_active = False
                    if CAMERA_IN_AGENT and agent.policy.consent_active and agent.policy.camera_allowed:
                        agent.camera.start()
                    self._finish_json(200, {"success": True, "state": "started"})
                except Exception as exc:
                    self._finish_json(500, {"success": False, "error": str(exc)})

            def log_message(self, _format: str, *_args: Any) -> None:
                return

        self._bootstrap_server = http.server.ThreadingHTTPServer((CONTROL_BIND_HOST, port), Handler)
        self._bootstrap_thread = threading.Thread(
            target=self._bootstrap_server.serve_forever,
            daemon=True,
            name="agent-bridge-server",
        )
        self._bootstrap_thread.start()


if __name__ == "__main__":
    print("Starting Admin View Desktop Security Agent...")
    start_watchdog()
    agent = DesktopSecurityAgent()
    restore_lock_if_needed()
    try:
        agent.run()
    except KeyboardInterrupt:
        agent.stop()
        print("Agent stopped")
