"""
Windows Service for AdminView Agent.
Install:   python agent_service.py install
Start:     python agent_service.py start
Stop:      python agent_service.py stop
Remove:    python agent_service.py remove
Auto mode: python agent_service.py --startup=auto install
"""
import subprocess
import sys
import time
from pathlib import Path

import servicemanager
import win32event
import win32service
import win32serviceutil

AGENT = str(Path(__file__).resolve().parent / 'windows_mvp_agent.py')
PYTHON = sys.executable
CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class AdminViewAgentService(win32serviceutil.ServiceFramework):
    _svc_name_ = 'AdminViewAgent'
    _svc_display_name_ = 'AdminView Security Agent'
    _svc_description_ = (
        'AdminView insider-threat monitoring agent. '
        'Manages behavioral tracking and workstation lock.'
    )

    def __init__(self, args):
        win32serviceutil.ServiceFramework.__init__(self, args)
        self.stop_event = win32event.CreateEvent(None, 0, 0, None)
        self._process = None

    def SvcStop(self):
        self.ReportServiceStatus(win32service.SERVICE_STOP_PENDING)
        win32event.SetEvent(self.stop_event)
        if self._process:
            self._process.terminate()

    def SvcDoRun(self):
        servicemanager.LogMsg(
            servicemanager.EVENTLOG_INFORMATION_TYPE,
            servicemanager.PYS_SERVICE_STARTED,
            (self._svc_name_, ''),
        )
        self._run()

    def _run(self):
        while True:
            self._process = subprocess.Popen(
                [PYTHON, AGENT],
                creationflags=CREATE_NO_WINDOW,
            )
            while True:
                result = win32event.WaitForSingleObject(self.stop_event, 2000)
                if result == win32event.WAIT_OBJECT_0:
                    return
                if self._process.poll() is not None:
                    break
            time.sleep(3)


if __name__ == '__main__':
    if len(sys.argv) == 1:
        servicemanager.Initialize()
        servicemanager.PrepareToHostSingle(AdminViewAgentService)
        servicemanager.StartServiceCtrlDispatcher()
    else:
        win32serviceutil.HandleCommandLine(AdminViewAgentService)
