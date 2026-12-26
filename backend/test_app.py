import unittest
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

import app as backend_app


class HandTrackingApiTests(unittest.TestCase):
    def setUp(self):
        self.client = backend_app.app.test_client()
        self.client.post("/stop-camera")

    def tearDown(self):
        self.client.post("/stop-camera")

    def test_hand_position_requires_started_camera(self):
        response = self.client.get("/hand-position")

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"], "Camera is not running")

    def test_cors_only_allows_local_frontend_origins(self):
        allowed = self.client.get(
            "/health",
            headers={"Origin": "http://localhost:5173"},
        )
        selected_port = self.client.get(
            "/health",
            headers={"Origin": "http://localhost:5174"},
        )
        disallowed = self.client.get(
            "/health",
            headers={"Origin": "https://example.com"},
        )

        self.assertEqual(
            allowed.headers["Access-Control-Allow-Origin"],
            "http://localhost:5173",
        )
        self.assertEqual(
            selected_port.headers["Access-Control-Allow-Origin"],
            "http://localhost:5174",
        )
        self.assertNotIn("Access-Control-Allow-Origin", disallowed.headers)

    def test_hand_position_returns_index_finger_x(self):
        camera = Mock()
        camera.isOpened.return_value = True
        camera.read.return_value = (True, object())
        tracker = Mock()
        tracker.detect_for_video.return_value = SimpleNamespace(
            hand_landmarks=[
                [SimpleNamespace(x=0.0) for _ in range(8)]
                + [SimpleNamespace(x=0.74)]
            ]
        )

        with (
            patch.object(backend_app.cv2, "VideoCapture", return_value=camera),
            patch.object(backend_app, "_create_landmarker", return_value=tracker),
            patch.object(backend_app.cv2, "flip", return_value=object()),
            patch.object(backend_app.cv2, "cvtColor", return_value=object()),
            patch.object(backend_app.mp, "Image", return_value=object()),
        ):
            start_response = self.client.post("/start-camera")
            hand_response = self.client.get("/hand-position")
            stop_response = self.client.post("/stop-camera")

        self.assertEqual(start_response.status_code, 200)
        self.assertEqual(start_response.json["status"], "ok")
        self.assertEqual(hand_response.status_code, 200)
        self.assertEqual(hand_response.json, {"detected": True, "x": 0.74})
        self.assertEqual(stop_response.status_code, 200)
        tracker.detect_for_video.assert_called_once()
        tracker.close.assert_called_once()
        camera.release.assert_called_once()

    def test_start_camera_reports_unavailable_camera(self):
        cameras = [Mock() for _ in range(3)]
        for camera in cameras:
            camera.isOpened.return_value = False

        with patch.object(
            backend_app.cv2,
            "VideoCapture",
            side_effect=cameras,
        ) as video_capture:
            response = self.client.post("/start-camera")

        self.assertEqual(response.status_code, 503)
        self.assertIn("Could not open the camera", response.json["error"])
        self.assertEqual(video_capture.call_count, 3)
        for camera in cameras:
            camera.release.assert_called_once()

    def test_start_camera_falls_back_to_media_foundation(self):
        directshow_camera = Mock()
        directshow_camera.isOpened.return_value = False
        media_foundation_camera = Mock()
        media_foundation_camera.isOpened.return_value = True
        tracker = Mock()

        with (
            patch.object(
                backend_app.cv2,
                "VideoCapture",
                side_effect=[directshow_camera, media_foundation_camera],
            ) as video_capture,
            patch.object(backend_app, "_create_landmarker", return_value=tracker),
        ):
            response = self.client.post("/start-camera")
            stop_response = self.client.post("/stop-camera")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(stop_response.status_code, 200)
        self.assertEqual(
            video_capture.call_args_list,
            [
                call(0, backend_app.cv2.CAP_DSHOW),
                call(0, backend_app.cv2.CAP_MSMF),
            ],
        )
        directshow_camera.release.assert_called_once()
        media_foundation_camera.release.assert_called_once()


if __name__ == "__main__":
    unittest.main()
