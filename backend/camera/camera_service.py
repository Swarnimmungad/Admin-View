"""Admin View Camera Service (independent from desktop agent).

Runs local control server on 127.0.0.1:17778 with:
- GET /status
- POST /start
- POST /stop

Privacy-first:
- No face recognition / identity
- No raw frame persistence
- Metadata-only telemetry to backend /api/camera/telemetry
"""

from __future__ import annotations

import http.server
import json
import os
import threading
import time
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import requests

try:
    import cv2  # type: ignore
except Exception:  # pragma: no cover
    cv2 = None


API_BASE = os.getenv("EMPLOYEE_API_BASE", "http://localhost:5000/api")
CONTROL_PORT = int(os.getenv("CAMERA_SERVICE_PORT", "17778"))
CAMERA_FPS = float(os.getenv("CAMERA_SERVICE_FPS", "1.5"))
POLL_SEC = max(0.4, 1.0 / max(0.5, CAMERA_FPS))
TELEMETRY_TIMEOUT_SEC = int(os.getenv("CAMERA_TELEMETRY_TIMEOUT_SEC", "8"))
RETRY_BASE_SEC = int(os.getenv("CAMERA_RETRY_BASE_SEC", "10"))
RETRY_MAX_SEC = int(os.getenv("CAMERA_RETRY_MAX_SEC", "180"))


class CameraService:
    def __init__(self) -> None:
        self.running = True
        self.capture_active = False
        self.camera_enabled = False
        self.camera_in_use = False
        self.camera_permission_denied = False
        self.last_error = ""
        self.last_start_ts = ""
        self.last_telemetry_ts = ""
        self.next_retry_ts = 0.0
        self.retry_delay_sec = max(5, RETRY_BASE_SEC)
        self.token = ""
        self.employee_id = ""
        self.device_id = ""
        self.capture = None
        self.server: Optional[http.server.HTTPServer] = None
        self.server_thread: Optional[threading.Thread] = None
        self.worker_thread: Optional[threading.Thread] = None
        self.face_cascade = None
        self.phone_detection_mode = "heuristic"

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

    def start_http(self) -> None:
        service = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def _cors(self) -> None:
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")

            def do_OPTIONS(self) -> None:  # noqa: N802
                self.send_response(204)
                self._cors()
                self.end_headers()

            def do_GET(self) -> None:  # noqa: N802
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path != "/status":
                    self.send_response(404)
                    self._cors()
                    self.end_headers()
                    return
                payload = service.status_payload()
                body = json.dumps(payload).encode("utf-8")
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self) -> None:  # noqa: N802
                parsed = urllib.parse.urlparse(self.path)
                if parsed.path not in ("/start", "/stop"):
                    self.send_response(404)
                    self._cors()
                    self.end_headers()
                    return

                try:
                    if parsed.path == "/stop":
                        service.stop_capture("stopped_by_request")
                        self.send_response(200)
                        self._cors()
                        self.send_header("Content-Type", "application/json")
                        self.end_headers()
                        self.wfile.write(b'{"success":true,"state":"stopped"}')
                        return

                    length = int(self.headers.get("Content-Length", "0"))
                    body = self.rfile.read(length) if length > 0 else b"{}"
                    data = json.loads(body.decode("utf-8", errors="ignore"))
                    token = data.get("camera_token", "")
                    employee_id = data.get("employeeId", "")
                    device_id = data.get("deviceId", "")
                    if not token or not employee_id or not device_id:
                        self.send_response(400)
                        self._cors()
                        self.send_header("Content-Type", "application/json")
                        self.end_headers()
                        self.wfile.write(
                            b'{"success":false,"message":"camera_token, employeeId, deviceId required"}'
                        )
                        return
                    duplicate = (
                        service.capture_active
                        and service.token == token
                        and service.employee_id == employee_id
                        and service.device_id == device_id
                    )
                    service.token = token
                    service.employee_id = employee_id
                    service.device_id = device_id
                    service.capture_active = True
                    service.last_start_ts = datetime.now(timezone.utc).isoformat()
                    self.send_response(200)
                    self._cors()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    body = {"success": True, "state": "started", "duplicate": duplicate}
                    self.wfile.write(json.dumps(body).encode("utf-8"))
                except Exception as exc:
                    self.send_response(500)
                    self._cors()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(
                        json.dumps({"success": False, "message": str(exc)}).encode("utf-8")
                    )

            def log_message(self, _format: str, *_args: Any) -> None:
                return

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", CONTROL_PORT), Handler)
        self.server_thread = threading.Thread(
            target=self.server.serve_forever,
            daemon=True,
            name="camera-service-http",
        )
        self.server_thread.start()

    def _open_camera(self) -> bool:
        if cv2 is None:
            self.last_error = "opencv_unavailable"
            self.camera_permission_denied = True
            return False
        now = time.time()
        if now < self.next_retry_ts:
            return False

        self.camera_enabled = False
        self.camera_in_use = False
        self.camera_permission_denied = False
        self.last_error = ""

        attempts = [(0, None), (1, None)]
        if os.name == "nt":
            attempts.extend([(0, cv2.CAP_DSHOW), (1, cv2.CAP_DSHOW)])

        for index, backend in attempts:
            cap = None
            try:
                cap = cv2.VideoCapture(index) if backend is None else cv2.VideoCapture(index, backend)
                if cap is not None and cap.isOpened():
                    self.capture = cap
                    self.camera_enabled = True
                    self.next_retry_ts = 0.0
                    self.retry_delay_sec = max(5, RETRY_BASE_SEC)
                    return True
                if cap is not None:
                    cap.release()
            except Exception as exc:
                self.last_error = str(exc)
                if cap is not None:
                    try:
                        cap.release()
                    except Exception:
                        pass

        self.camera_in_use = True
        self.camera_permission_denied = True
        self.last_error = self.last_error or "camera_unavailable_or_busy"
        self.next_retry_ts = now + self.retry_delay_sec
        self.retry_delay_sec = min(RETRY_MAX_SEC, self.retry_delay_sec * 2)
        return False

    def _close_camera(self) -> None:
        self.camera_enabled = False
        if self.capture is not None:
            try:
                self.capture.release()
            except Exception:
                pass
        self.capture = None

    def stop_capture(self, reason: str) -> None:
        self.capture_active = False
        self.token = ""
        self.employee_id = ""
        self.device_id = ""
        self.last_error = reason
        self._close_camera()

    def _detect_phone(self, gray_frame):
        # Heuristic rectangle/edge density in lower-mid frame; no object identity.
        h, w = gray_frame.shape
        roi = gray_frame[int(h * 0.55) : h, int(w * 0.2) : int(w * 0.8)]
        if roi.size == 0:
            return False, 0.0
        edges = cv2.Canny(roi, 50, 150)
        density = float(edges.mean()) / 255.0
        confidence = max(0.0, min(1.0, density * 1.4))
        return confidence > 0.35, round(confidence, 3)

    def _extract_metadata(self, frame) -> Dict[str, Any]:
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = []
        if self.face_cascade is not None:
            faces = self.face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4)
        face_count = int(len(faces) if faces is not None else 0)

        head_pose = {"yaw": 0.0, "pitch": 0.0, "roll": 0.0}
        eye_gaze = "center"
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

        phone_detected, phone_confidence = self._detect_phone(gray)
        motion_level = float(cv2.Laplacian(gray, cv2.CV_64F).var()) / 1000.0
        return {
            "face_count": face_count,
            "phone_detected": bool(phone_detected),
            "phone_confidence": float(phone_confidence),
            "head_pose": head_pose,
            "eye_gaze": eye_gaze,
            "motion_level": round(max(0.0, motion_level), 4),
            "ts": datetime.now(timezone.utc).isoformat(),
        }

    def _post_telemetry(self, payload: Dict[str, Any]) -> bool:
        if not self.token:
            return False
        try:
            response = requests.post(
                f"{API_BASE}/camera/telemetry",
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json",
                    "X-Device-Id": self.device_id,
                },
                data=json.dumps(
                    {
                        "employeeId": self.employee_id,
                        "deviceId": self.device_id,
                        **payload,
                    }
                ),
                timeout=TELEMETRY_TIMEOUT_SEC,
            )
            if response.status_code == 403:
                self.stop_capture("consent_revoked")
                return False
            if response.status_code == 401:
                self.stop_capture("camera_token_invalid")
                return False
            if response.status_code >= 300:
                self.last_error = f"telemetry_http_{response.status_code}"
                return False
            self.last_telemetry_ts = datetime.now(timezone.utc).isoformat()
            return True
        except Exception as exc:
            self.last_error = f"telemetry_error:{exc}"
            return False

    def worker(self) -> None:
        while self.running:
            if not self.capture_active:
                self._close_camera()
                time.sleep(0.4)
                continue
            if not self.camera_enabled and not self._open_camera():
                time.sleep(0.6)
                continue
            if self.capture is None:
                time.sleep(0.4)
                continue
            ok, frame = self.capture.read()
            if not ok or frame is None:
                self.last_error = "camera_read_failed"
                self._close_camera()
                time.sleep(0.8)
                continue
            try:
                payload = self._extract_metadata(frame)
                self._post_telemetry(payload)
            except Exception as exc:
                self.last_error = f"camera_processing_error:{exc}"
            time.sleep(POLL_SEC)

    def status_payload(self) -> Dict[str, Any]:
        reason = "active" if self.camera_enabled else "inactive"
        if self.camera_permission_denied:
            reason = "permission_denied_or_unavailable"
        elif self.camera_in_use:
            reason = "camera_busy"
        elif self.last_error:
            reason = self.last_error
        return {
            "success": True,
            "running": self.running,
            "capture_active": self.capture_active,
            "camera": {
                "camera_available": cv2 is not None,
                "camera_enabled": self.camera_enabled,
                "camera_permission_denied": self.camera_permission_denied,
                "camera_in_use": self.camera_in_use,
                "camera_status_reason": reason,
                "camera_status_detail": self.last_error or reason,
                "camera_next_retry_sec": max(0, int(self.next_retry_ts - time.time())),
                "phone_detection_mode": self.phone_detection_mode,
                "biometric_identity": False,
            },
            "auth": {
                "has_camera_token": bool(self.token),
                "employee_id": self.employee_id,
                "device_id": self.device_id,
            },
            "last_start_ts": self.last_start_ts,
            "last_telemetry_ts": self.last_telemetry_ts,
        }

    def run(self) -> None:
        self.start_http()
        self.worker_thread = threading.Thread(target=self.worker, daemon=True, name="camera-worker")
        self.worker_thread.start()
        while self.running:
            time.sleep(0.8)

    def shutdown(self) -> None:
        self.running = False
        self.stop_capture("service_shutdown")
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None


if __name__ == "__main__":
    print("Starting Admin View Camera Service...")
    service = CameraService()
    try:
        service.run()
    except KeyboardInterrupt:
        service.shutdown()
        print("Camera service stopped")
