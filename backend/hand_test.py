
import cv2
import mediapipe as mp
import os
import time

from mediapipe.tasks import python
from mediapipe.tasks.python import vision

MODEL_PATH = os.path.join(
    os.path.dirname(__file__),
    "models",
    "hand_landmarker.task"
)

options = vision.HandLandmarkerOptions(
    base_options=python.BaseOptions(
        model_asset_path=MODEL_PATH
    ),
    running_mode=vision.RunningMode.VIDEO,
    num_hands=1,
    min_hand_detection_confidence=0.3,
    min_hand_presence_confidence=0.3,
    min_tracking_confidence=0.3
)

tracker = vision.HandLandmarker.create_from_options(options)

camera = cv2.VideoCapture(0, cv2.CAP_DSHOW)

if not camera.isOpened():
    print("Camera not found!")
    exit()

print("Show your full hand to the camera.")

while True:
    success, frame = camera.read()

    if not success:
        break

    frame = cv2.flip(frame, 1)

    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

    mp_image = mp.Image(
        image_format=mp.ImageFormat.SRGB,
        data=rgb
    )

    timestamp = time.monotonic_ns() // 1_000_000

    result = tracker.detect_for_video(
        mp_image,
        timestamp
    )

    if result.hand_landmarks:
        hand = result.hand_landmarks[0]

        x = hand[8].x
        y = hand[8].y

        cv2.putText(
            frame,
            f"HAND DETECTED X: {x:.2f}",
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            (0, 255, 0),
            2
        )

        for point in hand:
            px = int(point.x * frame.shape[1])
            py = int(point.y * frame.shape[0])
            cv2.circle(frame, (px, py), 4, (0, 255, 0), -1)

    else:
        cv2.putText(
            frame,
            "NO HAND DETECTED",
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            (0, 0, 255),
            2
        )

    cv2.imshow("JINGLE JET HAND TRACKING TEST", frame)

    if cv2.waitKey(1) & 0xFF == ord("q"):
        break

camera.release()
tracker.close()
cv2.destroyAllWindows()
