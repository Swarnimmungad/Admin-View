import argparse
import ctypes
import os
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

import requests
import tkinter as tk

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

GWL_STYLE = -16
GWL_EXSTYLE = -20
WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000
WS_MINIMIZEBOX = 0x00020000
WS_MAXIMIZEBOX = 0x00010000
WS_SYSMENU = 0x00080000
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_APPWINDOW = 0x00040000
HWND_TOPMOST = -1
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from persistence_manager import PersistenceManager


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument('--employee-id', required=True)
    parser.add_argument('--session-id', required=True)
    parser.add_argument('--reason', required=True)
    parser.add_argument('--backend-url', required=True)
    parser.add_argument('--agent-secret', required=True)
    parser.add_argument('--dev-mode', action='store_true')
    parser.add_argument('--unlock-code', default='')
    return parser.parse_args()


class AdminViewLock:
    MAX_ATTEMPTS = 5

    def __init__(self, args):
        self.employee_id = args.employee_id
        self.session_id = args.session_id
        self.reason = args.reason
        self.backend_url = args.backend_url.rstrip('/')
        self.agent_secret = args.agent_secret
        self.dev_mode = args.dev_mode
        self.dev_code = args.unlock_code or ''
        self.attempts = 0
        self.locked = True
        self.root = None
        self.status_var = None
        self.attempts_var = None
        self.submit_btn = None
        self.entry_frame = None
        self._is_verifying = False
        self._lock_time_label = None
        self._digits = []
        self._escape_count = 0   # tracks triple-Escape dev exit presses
        self._build_ui()

    def _build_ui(self):
        self.root = tk.Tk()
        self.root.title('AdminView Security Lock')
        self.root.attributes('-fullscreen', True)
        self.root.attributes('-topmost', True)
        self.root.configure(bg='#0a0a0f')
        self.root.resizable(False, False)
        self.root.protocol('WM_DELETE_WINDOW', self._blocked)

        for key in (
            '<Alt-F4>', '<Alt-Tab>', '<Control-Escape>', '<Escape>',
            '<F1>', '<F2>', '<F3>', '<F4>', '<F5>', '<F6>',
            '<F7>', '<F8>', '<F9>', '<F10>', '<F11>', '<F12>',
        ):
            self.root.bind(key, self._blocked)

        # In dev mode, override Escape so three quick presses act as an
        # emergency exit — useful when the code entry gets stuck or frozen.
        if self.dev_mode:
            self.root.bind('<Escape>', self._dev_escape)

        screen_width = self.root.winfo_screenwidth()
        tk.Label(
            self.root,
            text='ADMINVIEW',
            font=('Arial', 16, 'bold'),
            bg='#0a0a0f',
            fg='#1a9e6e',
        ).pack(pady=(48, 6))

        tk.Label(
            self.root,
            text='WORKSTATION LOCKED',
            font=('Arial', 30, 'bold'),
            bg='#0a0a0f',
            fg='#ffffff',
        ).pack(pady=(8, 0))

        tk.Label(
            self.root,
            text='Secured by AdminView - IT Administrator',
            font=('Arial', 11),
            bg='#0a0a0f',
            fg='#6b7280',
        ).pack()

        reason_frame = tk.Frame(self.root, bg='#1c1c2e')
        reason_frame.pack(pady=24, padx=int(screen_width * 0.25), fill='x')
        tk.Label(
            reason_frame,
            text=f'Reason: {self.reason}',
            font=('Arial', 11),
            bg='#1c1c2e',
            fg='#f59e0b',
            wraplength=int(screen_width * 0.45),
            pady=14,
            padx=20,
        ).pack()

        tk.Label(
            self.root,
            text=f'Employee: {self.employee_id}',
            font=('Arial', 10),
            bg='#0a0a0f',
            fg='#4b5563',
        ).pack()

        if self.dev_mode and self.dev_code:
            dev_frame = tk.Frame(
                self.root,
                bg='#052e16',
                highlightbackground='#1a9e6e',
                highlightthickness=2,
            )
            dev_frame.pack(pady=12, padx=int(screen_width * 0.30), fill='x')
            tk.Label(
                dev_frame,
                text='DEV MODE - Unlock Code',
                font=('Arial', 9, 'bold'),
                bg='#052e16',
                fg='#86efac',
            ).pack(pady=(8, 2))
            tk.Label(
                dev_frame,
                text=' '.join(self.dev_code),
                font=('Courier New', 28, 'bold'),
                bg='#052e16',
                fg='#4ade80',
            ).pack(pady=(0, 10))
            tk.Label(
                dev_frame,
                text='This box is hidden in production mode',
                font=('Arial', 8),
                bg='#052e16',
                fg='#166534',
            ).pack(pady=(0, 4))
            tk.Button(
                dev_frame,
                text='EXIT LOCK  (Dev Only)',
                font=('Arial', 9, 'bold'),
                bg='#7f1d1d',
                fg='#fca5a5',
                activebackground='#991b1b',
                activeforeground='#ffffff',
                relief='flat',
                bd=0,
                padx=18,
                pady=6,
                cursor='hand2',
                command=self._dev_force_exit,
            ).pack(pady=(0, 6))
            tk.Label(
                dev_frame,
                text='or press  Esc × 3  to emergency-exit',
                font=('Arial', 8),
                bg='#052e16',
                fg='#4b5563',
            ).pack(pady=(0, 8))

        self.entry_frame = tk.Frame(self.root, bg='#0a0a0f')
        self.entry_frame.pack(pady=28)

        tk.Label(
            self.entry_frame,
            text='Enter 6-Digit Unlock Code',
            font=('Arial', 13, 'bold'),
            bg='#0a0a0f',
            fg='#d1d5db',
        ).pack(pady=(0, 12))

        boxes_frame = tk.Frame(self.entry_frame, bg='#0a0a0f')
        boxes_frame.pack()
        for idx in range(6):
            entry = tk.Entry(
                boxes_frame,
                width=3,
                font=('Courier New', 24, 'bold'),
                justify='center',
                bg='#1f2937',
                fg='#1a9e6e',
                insertbackground='#1a9e6e',
                relief='flat',
                bd=0,
                show='',
            )
            entry.grid(row=0, column=idx, padx=5, ipady=10)
            entry.bind('<KeyRelease>', lambda event, current=idx: self._on_digit(event, current))
            entry.bind('<Button-1>', self._allow_entry_focus)
            entry.bind('<Control-v>', self._handle_paste)
            entry.bind('<Control-V>', self._handle_paste)
            self._digits.append(entry)
        self.root.after(50, self._focus_active_digit)

        self.status_var = tk.StringVar(value='')
        tk.Label(
            self.entry_frame,
            textvariable=self.status_var,
            font=('Arial', 11),
            bg='#0a0a0f',
            fg='#ef4444',
        ).pack(pady=8)

        self.attempts_var = tk.StringVar(value=f'Attempts remaining: {self.MAX_ATTEMPTS}')
        tk.Label(
            self.entry_frame,
            textvariable=self.attempts_var,
            font=('Arial', 9),
            bg='#0a0a0f',
            fg='#6b7280',
        ).pack()

        self.submit_btn = tk.Button(
            self.entry_frame,
            text='UNLOCK',
            font=('Arial', 12, 'bold'),
            bg='#1a9e6e',
            fg='white',
            relief='flat',
            bd=0,
            padx=44,
            pady=11,
            cursor='hand2',
            command=self._submit,
        )
        self.submit_btn.pack(pady=14)
        self.submit_btn.bind('<Button-1>', self._allow_button_click, add='+')

        tk.Label(
            self.root,
            text='Contact IT Admin for assistance',
            font=('Arial', 9),
            bg='#0a0a0f',
            fg='#374151',
        ).pack(side='bottom', pady=8)
        self._lock_time_label = tk.Label(
            self.root,
            text='Locked: ' + datetime.now().strftime('%d/%m/%Y %H:%M:%S'),
            font=('Arial', 9),
            bg='#0a0a0f',
            fg='#374151',
        )
        self._lock_time_label.pack(side='bottom')

        self.root.after(400, self._win32_harden)
        self._start_topmost_thread()
        self._start_poll_thread()

    def _on_digit(self, event, idx):
        if self._is_verifying:
            return
        # Handle backspace: clear current box and move back
        if event.keysym == 'BackSpace':
            if not self._digits[idx].get() and idx > 0:
                self._digits[idx - 1].focus_set()
            else:
                self._digits[idx].delete(0, 'end')
            return
        value = self._digits[idx].get()
        if not value:
            return
        # Keep only the last digit to avoid double-modification flickering.
        # Do NOT call _normalize_entry_value here — it does a delete+insert
        # which fires another KeyRelease and creates a flicker loop.
        digits_only = ''.join(c for c in value if c.isdigit())
        if not digits_only:
            self._digits[idx].delete(0, 'end')
            return
        char = digits_only[-1]
        if self._digits[idx].get() != char:
            self._digits[idx].delete(0, 'end')
            self._digits[idx].insert(0, char)
        if idx < 5:
            self._digits[idx + 1].focus_set()
        else:
            self.root.after(80, self._submit)

    def _get_entered_code(self):
        return ''.join(self._normalize_entry_value(entry) for entry in self._digits)

    def _normalize_entry_value(self, entry):
        value = ''.join(char for char in entry.get() if char.isdigit())
        if not value:
            if entry.get():
                entry.delete(0, 'end')
            return ''
        normalized = value[-1]
        if entry.get() != normalized:
            entry.delete(0, 'end')
            entry.insert(0, normalized)
        return normalized

    def _focus_active_digit(self):
        for entry in self._digits:
            if str(entry.cget('state')) == 'normal' and not entry.get():
                entry.focus_set()
                return
        for entry in reversed(self._digits):
            if str(entry.cget('state')) == 'normal':
                entry.focus_set()
                return

    def _allow_entry_focus(self, event):
        try:
            event.widget.focus_set()
        except Exception:
            pass
        return None

    def _allow_button_click(self, _event):
        return None

    def _handle_paste(self, _event):
        try:
            pasted = self.root.clipboard_get()
        except Exception:
            return 'break'

        digits = ''.join(char for char in pasted if char.isdigit())[:6]
        if not digits:
            return 'break'

        for idx, entry in enumerate(self._digits):
            entry.delete(0, 'end')
            if idx < len(digits):
                entry.insert(0, digits[idx])

        if len(digits) == 6:
            self.root.after_idle(self._submit)
        else:
            self._focus_active_digit()
        return 'break'

    def _submit(self):
        if self._is_verifying:
            return
        self.root.update_idletasks()
        code = self._get_entered_code()
        if len(code) != 6:
            filled = sum(1 for d in self._digits if d.get())
            if filled < 6:
                self.status_var.set(f'Enter all 6 digits ({filled}/6 entered).')
            else:
                code = ''.join(self._normalize_entry_value(d) for d in self._digits if d.get())
                if len(code) != 6:
                    self.status_var.set('Enter all 6 digits.')
                    return
            self._focus_active_digit()
            if len(code) != 6:
                return
        self._is_verifying = True
        self.submit_btn.config(state='disabled', text='Verifying...')
        self.status_var.set('')
        for entry in self._digits:
            entry.config(state='disabled')
        threading.Thread(target=self._verify, args=(code,), daemon=True).start()

    def _verify(self, code):
        if not self.locked:
            return
        self.attempts += 1
        remaining = self.MAX_ATTEMPTS - self.attempts
        self._report_unlock_attempt(code)

        # Local code check: unlock immediately when the displayed code matches,
        # then notify the backend in the background.
        # IMPORTANT: the background call is mandatory — without it the backend's
        # LockCode stays isUsed=false and the Session stays "locked", so the
        # admin panel never flips "Emergency Unlock" → "Lock".
        if self.dev_code and code == self.dev_code.strip():
            threading.Thread(
                target=self._notify_backend_unlock, args=(code,), daemon=True
            ).start()
            self.root.after(
                0,
                lambda: self._unlock('CODE_ENTRY', self.employee_id, 'Correct unlock code entered'),
            )
            return

        try:
            response = requests.post(
                f'{self.backend_url}/api/employee/verify-unlock-code',
                json={
                    'employeeId': self.employee_id,
                    'code': code,
                    'sessionId': self.session_id,
                    'attemptNumber': self.attempts,
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=10,
            )
            valid = response.ok and response.json().get('valid', False)
        except Exception as exc:
            self._is_verifying = False
            self.root.after(0, lambda: self._set_status(f'Network error: {exc}', reset=True))
            return

        if valid:
            self.root.after(
                0,
                lambda: self._unlock('CODE_ENTRY', self.employee_id, 'Correct unlock code entered'),
            )
            return

        self.root.after(0, lambda: self._wrong_code(remaining))

    def _notify_backend_unlock(self, code):
        """Background call to verify-unlock-code so the backend marks LockCode
        as used and sets Session status → active.  This is what makes the admin
        panel's 'Emergency Unlock' button flip back to 'Lock'."""
        try:
            requests.post(
                f'{self.backend_url}/api/employee/verify-unlock-code',
                json={
                    'employeeId': self.employee_id,
                    'code': code,
                    'sessionId': self.session_id,
                    'attemptNumber': self.attempts,
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=10,
            )
        except Exception:
            pass

    def _report_unlock_attempt(self, code):
        try:
            requests.post(
                f'{self.backend_url}/api/agent/security-event',
                json={
                    'employeeId': self.employee_id,
                    'sessionId': self.session_id,
                    'eventType': 'unlock_code_attempt',
                    'attemptNumber': self.attempts,
                    'codeLength': len(code or ''),
                    'timestamp': datetime.utcnow().isoformat(),
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=5,
            )
        except Exception:
            pass

    def _wrong_code(self, remaining):
        self._is_verifying = False
        for entry in self._digits:
            entry.config(state='normal')
            entry.delete(0, 'end')
        self._focus_active_digit()
        self.attempts_var.set(f'Attempts remaining: {max(0, remaining)}')
        if remaining <= 0:
            self._set_status('Maximum attempts exceeded. Contact IT Admin.', reset=False)
            self.submit_btn.config(state='disabled')
            for entry in self._digits:
                entry.config(state='disabled')
            threading.Thread(target=self._report_max_attempts, daemon=True).start()
        else:
            self._set_status(f'Wrong code. {remaining} left.', reset=True)

    def _set_status(self, message, reset=True):
        self.status_var.set(message)
        if reset:
            self.submit_btn.config(state='normal', text='UNLOCK')
            if not self._is_verifying:
                for entry in self._digits:
                    if str(entry.cget('state')) != 'disabled':
                        entry.config(state='normal')

    def _unlock(self, method, unlocked_by, reason):
        self.locked = False
        self._is_verifying = False
        threading.Thread(
            target=self._report_unlock_event,
            args=(method, unlocked_by, reason),
            daemon=True,
        ).start()
        PersistenceManager.clear_lock_state(self.employee_id)
        try:
            self.root.quit()
        except Exception:
            pass
        try:
            self.root.destroy()
        except Exception:
            pass
        raise SystemExit(0)

    def _report_unlock_event(self, method, unlocked_by, reason):
        try:
            requests.post(
                f'{self.backend_url}/api/agent/unlock-event',
                json={
                    'employeeId': self.employee_id,
                    'sessionId': self.session_id,
                    'unlockMethod': method,
                    'unlockedBy': unlocked_by,
                    'reason': reason,
                    'totalAttempts': self.attempts,
                    'timestamp': datetime.utcnow().isoformat(),
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=5,
            )
        except Exception:
            pass

    def _start_poll_thread(self):
        def poll():
            while self.locked:
                try:
                    response = requests.get(
                        f'{self.backend_url}/api/agent/lock-status/{self.employee_id}',
                        headers={'X-Agent-Secret': self.agent_secret},
                        timeout=5,
                    )
                    data = response.json() if response.ok else {}
                    force_unlock = data.get('forceUnlock') or data.get('isLocked') is False
                    if force_unlock:
                        self.root.after(
                            0,
                            lambda: self._unlock(
                                'ADMIN_REMOTE',
                                data.get('unlockedBy', 'Admin'),
                                data.get('unlockReason', 'Admin override'),
                            ),
                        )
                        break
                except Exception:
                    pass
                time.sleep(5)

        threading.Thread(target=poll, daemon=True).start()

    def _start_topmost_thread(self):
        def enforce():
            while self.locked:
                try:
                    self.root.after(0, self._reassert_topmost_main_thread)
                except Exception:
                    pass
                # 3 s is enough to recover from any window manager interference
                # without causing visible flicker on every cycle.
                time.sleep(3)

        threading.Thread(target=enforce, daemon=True).start()

    def _reassert_topmost_main_thread(self):
        try:
            self.root.attributes('-topmost', True)
            # Do NOT call root.lift() here — it forces a full window repaint on
            # every cycle and is the primary cause of the visible flicker.
            # SetWindowPos(HWND_TOPMOST) inside _win32_harden_main_thread already
            # keeps the window on top without triggering a repaint.
            self._win32_harden_main_thread()
        except Exception:
            pass

    def _win32_harden(self):
        self.root.after(0, self._win32_harden_main_thread)

    def _win32_harden_main_thread(self):
        """Must only be called on the main tkinter thread."""
        try:
            hwnd = user32.FindWindowW(None, 'AdminView Security Lock')
            if not hwnd:
                return
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            )
            style = user32.GetWindowLongW(hwnd, GWL_STYLE)
            style &= ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU)
            user32.SetWindowLongW(hwnd, GWL_STYLE, style)
            exstyle = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
            exstyle |= WS_EX_TOOLWINDOW
            exstyle &= ~WS_EX_APPWINDOW
            user32.SetWindowLongW(hwnd, GWL_EXSTYLE, exstyle)
        except Exception:
            pass

    def _dev_escape(self, event=None):
        """Triple-Escape emergency exit — dev mode only."""
        self._escape_count += 1
        remaining = 3 - self._escape_count
        if remaining > 0:
            self.status_var.set(f'[DEV] Press Esc {remaining} more time(s) to force-exit.')
        else:
            self._dev_force_exit()
        return 'break'

    def _dev_force_exit(self):
        """Immediately clear lock state and close the overlay — dev mode only."""
        print('[Lock][DEV] Force exit triggered.')
        PersistenceManager.clear_lock_state(self.employee_id)
        self.locked = False
        try:
            self.root.quit()
        except Exception:
            pass
        try:
            self.root.destroy()
        except Exception:
            pass
        raise SystemExit(0)

    def _blocked(self, event=None):
        threading.Thread(target=self._log_bypass, daemon=True).start()
        return 'break'

    def _log_bypass(self):
        try:
            requests.post(
                f'{self.backend_url}/api/agent/security-event',
                json={
                    'employeeId': self.employee_id,
                    'eventType': 'lock_bypass_attempt',
                    'timestamp': datetime.utcnow().isoformat(),
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=5,
            )
        except Exception:
            pass

    def _report_max_attempts(self):
        try:
            requests.post(
                f'{self.backend_url}/api/agent/security-event',
                json={
                    'employeeId': self.employee_id,
                    'eventType': 'max_unlock_attempts_exceeded',
                    'attempts': self.attempts,
                    'timestamp': datetime.utcnow().isoformat(),
                },
                headers={'X-Agent-Secret': self.agent_secret},
                timeout=5,
            )
        except Exception:
            pass

    def run(self):
        self.root.mainloop()


if __name__ == '__main__':
    arguments = parse_args()
    AdminViewLock(arguments).run()
