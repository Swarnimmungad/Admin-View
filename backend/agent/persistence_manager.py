import json
import os
import sys
from pathlib import Path
from datetime import datetime

try:
    import winreg
except ImportError:  # pragma: no cover
    winreg = None


AGENT_DIR = Path(__file__).resolve().parent
DATA_DIR = Path("C:/ProgramData/AdminView")
LOCK_FILE = DATA_DIR / "lock_state.json"
REGISTRY_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_NAME = "AdminViewAgent"


class PersistenceManager:
    @staticmethod
    def save_lock_state(
        employee_id,
        session_id,
        reason,
        backend_url,
        agent_secret="",
        dev_mode=False,
        unlock_code="",
    ):
        agent_env = os.environ.get("AGENT_ENV", "development")

        DATA_DIR.mkdir(parents=True, exist_ok=True)
        state = {
            "locked": True,
            "employeeId": employee_id,
            "sessionId": session_id,
            "reason": reason,
            "backendUrl": backend_url,
            "agentSecret": agent_secret,
            "devMode": dev_mode,
            "unlockCode": unlock_code if dev_mode else "",
            "lockedAt": datetime.utcnow().isoformat(),
            "noRestoreOnReboot": agent_env == "development",
        }
        LOCK_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")

        if agent_env != "development":
            PersistenceManager._set_startup_registry()
        else:
            print("[PersistenceManager] DEV MODE: skipping registry startup entry")

    @staticmethod
    def clear_lock_state(employee_id=None):
        if LOCK_FILE.exists():
            try:
                LOCK_FILE.unlink()
            except Exception:
                pass

    @staticmethod
    def get_lock_state():
        agent_env = os.environ.get("AGENT_ENV", "development")
        if agent_env == "development":
            if LOCK_FILE.exists():
                print(
                    "[PersistenceManager] DEV MODE: clearing stale lock_state.json on startup"
                )
                try:
                    LOCK_FILE.unlink()
                except Exception:
                    pass
            return None

        if not LOCK_FILE.exists():
            return None
        try:
            return json.loads(LOCK_FILE.read_text(encoding="utf-8"))
        except Exception:
            return None

    @staticmethod
    def _set_startup_registry():
        if winreg is None:
            return
        try:
            agent = str(AGENT_DIR / "windows_mvp_agent.py")
            python = sys.executable
            cmd = f'"{python}" "{agent}"'
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                REGISTRY_KEY,
                0,
                winreg.KEY_SET_VALUE,
            )
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, cmd)
            winreg.CloseKey(key)
        except Exception as exc:
            print(f"[Persistence] Registry: {exc}")

    @staticmethod
    def remove_startup_registry():
        if winreg is None:
            return
        try:
            key = winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                REGISTRY_KEY,
                0,
                winreg.KEY_SET_VALUE,
            )
            winreg.DeleteValue(key, APP_NAME)
            winreg.CloseKey(key)
        except Exception:
            pass
