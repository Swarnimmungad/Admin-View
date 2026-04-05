@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo ERROR: Run as Administrator.
    pause & exit /b 1
)
echo Stopping and removing AdminView Agent Service...
python agent_service.py stop
python agent_service.py remove
echo Done.
pause
