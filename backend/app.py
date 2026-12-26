import ctypes
import logging
import os
import threading
import time

import cv2
import mediapipe as mp
from flask import Flask, jsonify
from flask_cors import CORS
from mediapipe.tasks import python
from mediapipe.tasks.python import vision


app = Flask(__name__)
CORS(
    app,
    origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
)


def _windows_short_path(path):
    if os.name != "nt" or path.isascii():
        return path

    short_path_buffer = ctypes.create_unicode_buffer(32768)
    get_short_path = ctypes.windll.kernel32.GetShortPathNameW
    get_short_path.argtypes = (ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint)
    get_short_path.restype = ctypes.c_uint
    length = get_short_path(path, short_path_buffer, len(short_path_buffer))
    if length == 0:
        raise ctypes.WinError(ctypes.get_last_error())

    short_path = short_path_buffer.value
    if not short_path.isascii():
        raise OSError("Windows did not provide an ASCII short path for MediaPipe")
    return short_path


MODEL_PATH = _windows_short_path(
    os.path.join(
        os.path.dirname(__file__),
        "models",
        "hand_landmarker.task",
    )
)

camera_lock = threading.Lock()
camera = None
landmarker = None
last_timestamp_ms = 0


def _create_landmarker():
    if os.name == "nt":
        current_directory = os.getcwd()
        if not current_directory.isascii():
            os.chdir(_windows_short_path(current_directory))

    options = vision.HandLandmarkerOptions(
        base_options=python.BaseOptions(model_asset_path=MODEL_PATH),
        running_mode=vision.RunningMode.VIDEO,
        num_hands=1,
        min_hand_detection_confidence=0.3,
        min_hand_presence_confidence=0.3,
        min_tracking_confidence=0.3,
    )
    return vision.HandLandmarker.create_from_options(options)


def _open_camera():
    backends = (
        ("DirectShow", cv2.CAP_DSHOW),
        ("Media Foundation", cv2.CAP_MSMF),
        ("automatic", None),
    )

    for backend_name, backend in backends:
        try:
            new_camera = (
                cv2.VideoCapture(0)
                if backend is None
                else cv2.VideoCapture(0, backend)
            )
        except cv2.error:
            app.logger.exception("Could not open camera with %s", backend_name)
            continue

        if new_camera.isOpened():
            return new_camera

        new_camera.release()
        app.logger.warning("Camera 0 unavailable with %s", backend_name)

    return None


@app.get("/health")
def health():
    with camera_lock:
        camera_active = camera is not None
    return jsonify(status="ok", camera_active=camera_active)


@app.route("/start-camera", methods=["GET", "POST"])
def start_camera():
    global camera, landmarker, last_timestamp_ms

    with camera_lock:
        if camera is not None:
            return jsonify(status="ok", message="Camera is already running")

        new_camera = _open_camera()
        if new_camera is None:
            return jsonify(
                error=(
                    "Could not open the camera. Check Windows camera privacy "
                    "settings and close other apps that may be using it."
                )
            ), 503

        try:
            new_landmarker = _create_landmarker()
        except Exception:
            new_camera.release()
            app.logger.exception("Could not initialize the hand tracker")
            return jsonify(error="Could not initialize the hand tracker"), 500

        camera = new_camera
        landmarker = new_landmarker
        last_timestamp_ms = 0

    return jsonify(status="ok", message="Camera started")


@app.get("/hand-position")
def hand_position():
    global last_timestamp_ms

    with camera_lock:
        if camera is None or landmarker is None:
            return jsonify(error="Camera is not running"), 503

        success, frame = camera.read()
        if not success or frame is None:
            return jsonify(error="Could not read a frame from the camera"), 503

        frame = cv2.flip(frame, 1)
        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        timestamp_ms = max(time.monotonic_ns() // 1_000_000, last_timestamp_ms + 1)
        last_timestamp_ms = timestamp_ms

        try:
            result = landmarker.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame),
                timestamp_ms,
            )
        except Exception:
            app.logger.exception("Hand landmark detection failed")
            return jsonify(error="Hand landmark detection failed"), 500

    if not result.hand_landmarks:
        return jsonify(detected=False)

    return jsonify(detected=True, x=float(result.hand_landmarks[0][8].x))


@app.route("/stop-camera", methods=["GET", "POST"])
def stop_camera():
    global camera, landmarker

    with camera_lock:
        active_landmarker = landmarker
        active_camera = camera
        landmarker = None
        camera = None

        try:
            if active_landmarker is not None:
                active_landmarker.close()
        finally:
            if active_camera is not None:
                active_camera.release()

    return jsonify(status="ok", message="Camera stopped")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    app.run(host="127.0.0.1", port=5000, threaded=True)
