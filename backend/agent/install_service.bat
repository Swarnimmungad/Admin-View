@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: Run as Administrator.
    pause & exit /b 1
)
echo Installing AdminView Agent Service...
pip install pywin32 psutil requests >nul 2>&1
python agent_service.py --startup=auto install
python agent_service.py start
echo.
echo Done. Agent will now start automatically after every reboot.
pause
