"""
Standalone watchdog process.
Launched by the agent at startup.
Monitors lock_overlay.py and restarts it if killed.
"""
import subprocess
import sys
import time
from pathlib import Path

import psutil

from persistence_manager import PersistenceManager

OVERLAY = str(Path(__file__).resolve().parent / 'lock_overlay.py')
PYTHON = sys.executable
INTERVAL = 2
CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def overlay_running() -> bool:
    for process in psutil.process_iter(['cmdline']):
        try:
            cmdline = process.info.get('cmdline') or []
            if any('lock_overlay.py' in part for part in cmdline):
                return True
        except Exception:
            pass
    return False


def launch_overlay(state: dict):
    args = [
        PYTHON,
        OVERLAY,
        '--employee-id', state['employeeId'],
        '--session-id', state.get('sessionId', ''),
        '--reason', state.get('reason', 'Policy violation'),
        '--backend-url', state.get('backendUrl', 'http://localhost:5000'),
        '--agent-secret', state.get('agentSecret', ''),
    ]
    if state.get('devMode'):
        args.extend(['--dev-mode', '--unlock-code', state.get('unlockCode', '')])
    subprocess.Popen(args, creationflags=CREATE_NO_WINDOW)
    print('[Watchdog] Overlay (re)launched.')


def run():
    print('[Watchdog] Running.')
    while True:
        state = PersistenceManager.get_lock_state()
        if state and state.get('locked'):
            if not overlay_running():
                print('[Watchdog] Overlay gone - restarting.')
                launch_overlay(state)
        time.sleep(INTERVAL)


if __name__ == '__main__':
    run()
