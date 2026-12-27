import ctypes
import logging
import os
import threading
import time
import uuid

import cv2
import mediapipe as mp
import numpy as np
from flask import Flask, jsonify, request
from flask_cors import CORS
from mediapipe.tasks import python
from mediapipe.tasks.python import vision


app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024


def _allowed_origins():
    configured_origins = os.getenv("ALLOWED_ORIGINS", "")
    if configured_origins.strip():
        return [
            origin.strip().rstrip("/")
            for origin in configured_origins.split(",")
            if origin.strip()
        ]

    return [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ]


CORS(
    app,
    origins=_allowed_origins(),
    methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Session-ID"],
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

hand_landmarker = None
hand_lock = threading.Lock()
player_sessions = {}
SESSION_IDLE_SECONDS = 30 * 60
MAX_PLAYER_SESSIONS = 1000
MAX_FRAME_WIDTH = 640
MAX_FRAME_HEIGHT = 480


def _create_landmarker():
    if os.name == "nt":
        current_directory = os.getcwd()
        if not current_directory.isascii():
            os.chdir(_windows_short_path(current_directory))

    options = vision.HandLandmarkerOptions(
        base_options=python.BaseOptions(model_asset_path=MODEL_PATH),
        running_mode=vision.RunningMode.IMAGE,
        num_hands=1,
        min_hand_detection_confidence=0.3,
        min_hand_presence_confidence=0.3,
        min_tracking_confidence=0.3,
    )
    return vision.HandLandmarker.create_from_options(options)


def _get_landmarker():
    global hand_landmarker
    if hand_landmarker is None:
        hand_landmarker = _create_landmarker()
    return hand_landmarker


def _record_player_session(session_id, now):
    expired_sessions = [
        player_id
        for player_id, last_seen in player_sessions.items()
        if now - last_seen > SESSION_IDLE_SECONDS
    ]
    for player_id in expired_sessions:
        del player_sessions[player_id]

    if session_id not in player_sessions and len(player_sessions) >= MAX_PLAYER_SESSIONS:
        return False

    player_sessions[session_id] = now
    return True


@app.get("/health")
def health():
    return jsonify(status="ok")


@app.route("/start-camera", methods=["GET", "POST"])
def start_camera():
    return jsonify(
        error="Camera access is handled by each player's browser, not the server."
    ), 410


@app.route("/stop-camera", methods=["GET", "POST"])
def stop_camera():
    return jsonify(
        status="ok",
        message="Camera capture is managed in each player's browser.",
    )


@app.post("/hand-position")
def hand_position():
    global hand_landmarker

    session_header = request.headers.get("X-Session-ID", "")
    try:
        session_id = str(uuid.UUID(session_header))
    except (ValueError, AttributeError):
        return jsonify(error="A valid X-Session-ID UUID header is required"), 400

    if request.mimetype != "image/jpeg":
        return jsonify(error="Send a JPEG camera frame with Content-Type image/jpeg"), 415

    frame_bytes = request.get_data(cache=False)
    if not frame_bytes:
        return jsonify(error="The camera frame is empty"), 400

    frame = cv2.imdecode(
        np.frombuffer(frame_bytes, dtype=np.uint8),
        cv2.IMREAD_COLOR,
    )
    if frame is None:
        return jsonify(error="The camera frame is not a valid JPEG image"), 400

    height, width = frame.shape[:2]
    if width > MAX_FRAME_WIDTH or height > MAX_FRAME_HEIGHT:
        return jsonify(
            error=f"Camera frames must be no larger than {MAX_FRAME_WIDTH}x{MAX_FRAME_HEIGHT}"
        ), 413

    frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    now = time.monotonic()
    with hand_lock:
        if not _record_player_session(session_id, now):
            return jsonify(error="Too many active hand-tracking sessions"), 429

        try:
            tracker = _get_landmarker()
            result = tracker.detect(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)
            )
        except Exception:
            app.logger.exception("MediaPipe hand detection failed")
            return jsonify(error="Hand detection failed on the backend"), 500

    if not result.hand_landmarks:
        return jsonify(detected=False, session_id=session_id)

    return jsonify(
        detected=True,
        x=float(result.hand_landmarks[0][8].x),
        session_id=session_id,
    )


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify(error="Camera frame is too large"), 413


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    app.run(
        host="0.0.0.0",
        port=int(os.getenv("PORT", "5000")),
        threaded=True,
    )
