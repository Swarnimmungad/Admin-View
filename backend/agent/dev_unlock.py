"""
DEV UTILITY: Run this script to instantly clear any lock state
and kill the lock overlay. Use during development when the
lock screen is blocking your work.

Usage:
    python dev_unlock.py

This script does NOT exist in production builds.
"""
import os
import subprocess
import sys
from pathlib import Path

if os.environ.get("AGENT_ENV", "development") == "production":
    print("ERROR: dev_unlock.py cannot run in production mode.")
    sys.exit(1)

print("AdminView DEV UNLOCK UTILITY")
print("=" * 40)

lock_file = Path("C:/ProgramData/AdminView/lock_state.json")
if lock_file.exists():
    lock_file.unlink()
    print("Deleted lock_state.json")
else:
    print("lock_state.json not found (already clear)")

killed = 0
result = subprocess.run(
    ["tasklist", "/FI", "IMAGENAME eq python.exe", "/FO", "CSV"],
    capture_output=True,
    text=True,
)
for line in result.stdout.splitlines():
    if "python" in line.lower():
        parts = line.strip('"').split('","')
        if len(parts) >= 2:
            pid = parts[1].strip('"')
            check = subprocess.run(
                ["wmic", "process", "where", f"ProcessId={pid}", "get", "CommandLine"],
                capture_output=True,
                text=True,
            )
            if "lock_overlay" in check.stdout:
                subprocess.run(["taskkill", "/F", "/PID", pid], capture_output=True)
                killed += 1
                print(f"Killed lock_overlay process (PID {pid})")

if killed == 0:
    print("No lock overlay process found")

result2 = subprocess.run(
    ["wmic", "process", "where", 'CommandLine like "%watchdog.py%"', "get", "ProcessId"],
    capture_output=True,
    text=True,
)
for line in result2.stdout.splitlines():
    pid = line.strip()
    if pid.isdigit():
        subprocess.run(["taskkill", "/F", "/PID", pid], capture_output=True)
        print(f"Killed watchdog process (PID {pid})")

print()
print("Lock cleared. You can now restart the agent normally.")
print()
print("To prevent this happening again, confirm .env contains:")
print("  AGENT_ENV=development")
