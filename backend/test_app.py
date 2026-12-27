import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import Mock, patch

import cv2
import numpy as np

import app as backend_app


class HandTrackingApiTests(unittest.TestCase):
    def setUp(self):
        backend_app.hand_landmarker = None
        backend_app.player_sessions.clear()
        self.client = backend_app.app.test_client()
        self.frame = np.zeros((240, 320, 3), dtype=np.uint8)
        success, encoded = cv2.imencode(".jpg", self.frame)
        self.assertTrue(success)
        self.jpeg = encoded.tobytes()

    def tearDown(self):
        backend_app.hand_landmarker = None
        backend_app.player_sessions.clear()

    def test_health_endpoint_does_not_open_a_server_camera(self):
        with patch.object(backend_app.cv2, "VideoCapture") as video_capture:
            response = self.client.get("/health")
            legacy_start = self.client.post("/start-camera")
            legacy_stop = self.client.post("/stop-camera")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"status": "ok"})
        self.assertEqual(legacy_start.status_code, 410)
        self.assertIn("browser", legacy_start.json["error"])
        self.assertEqual(legacy_stop.status_code, 200)
        video_capture.assert_not_called()

    def test_hand_position_rejects_missing_or_invalid_session_id(self):
        missing = self.client.post(
            "/hand-position",
            data=self.jpeg,
            content_type="image/jpeg",
        )
        invalid = self.client.post(
            "/hand-position",
            headers={"X-Session-ID": "not-a-uuid"},
            data=self.jpeg,
            content_type="image/jpeg",
        )

        self.assertEqual(missing.status_code, 400)
        self.assertEqual(invalid.status_code, 400)

    def test_hand_position_requires_jpeg_frames(self):
        response = self.client.post(
            "/hand-position",
            headers={"X-Session-ID": str(uuid.uuid4())},
            data=b"frame",
            content_type="application/octet-stream",
        )

        self.assertEqual(response.status_code, 415)

    def test_hand_position_returns_each_player_result_in_its_own_session(self):
        first_session = str(uuid.uuid4())
        second_session = str(uuid.uuid4())
        tracker = Mock()
        tracker.detect.side_effect = [
            SimpleNamespace(
                hand_landmarks=[
                    [SimpleNamespace(x=0.0) for _ in range(8)]
                    + [SimpleNamespace(x=0.2)]
                ]
            ),
            SimpleNamespace(
                hand_landmarks=[
                    [SimpleNamespace(x=0.0) for _ in range(8)]
                    + [SimpleNamespace(x=0.8)]
                ]
            ),
        ]

        with (
            patch.object(backend_app, "_create_landmarker", return_value=tracker),
            patch.object(backend_app.cv2, "cvtColor", return_value=self.frame),
        ):
            first_response = self.client.post(
                "/hand-position",
                headers={"X-Session-ID": first_session},
                data=self.jpeg,
                content_type="image/jpeg",
            )
            second_response = self.client.post(
                "/hand-position",
                headers={"X-Session-ID": second_session},
                data=self.jpeg,
                content_type="image/jpeg",
            )

        self.assertEqual(first_response.status_code, 200)
        self.assertEqual(
            first_response.json,
            {"detected": True, "x": 0.2, "session_id": first_session},
        )
        self.assertEqual(second_response.status_code, 200)
        self.assertEqual(
            second_response.json,
            {"detected": True, "x": 0.8, "session_id": second_session},
        )
        self.assertEqual(set(backend_app.player_sessions), {first_session, second_session})
        self.assertEqual(tracker.detect.call_count, 2)

    def test_hand_position_returns_no_hand_for_a_valid_frame(self):
        session_id = str(uuid.uuid4())
        tracker = Mock()
        tracker.detect.return_value = SimpleNamespace(hand_landmarks=[])

        with (
            patch.object(backend_app, "_create_landmarker", return_value=tracker),
            patch.object(backend_app.cv2, "cvtColor", return_value=self.frame),
        ):
            response = self.client.post(
                "/hand-position",
                headers={"X-Session-ID": session_id},
                data=self.jpeg,
                content_type="image/jpeg",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json,
            {"detected": False, "session_id": session_id},
        )

    def test_hand_position_rejects_frames_larger_than_supported_size(self):
        session_id = str(uuid.uuid4())
        oversized_frame = np.zeros((481, 640, 3), dtype=np.uint8)
        success, encoded = cv2.imencode(".jpg", oversized_frame)
        self.assertTrue(success)

        response = self.client.post(
            "/hand-position",
            headers={"X-Session-ID": session_id},
            data=encoded.tobytes(),
            content_type="image/jpeg",
        )

        self.assertEqual(response.status_code, 413)

    def test_cors_allows_local_frontend_and_rejects_unconfigured_origin(self):
        allowed = self.client.get(
            "/health",
            headers={"Origin": "http://localhost:5173"},
        )
        disallowed = self.client.get(
            "/health",
            headers={"Origin": "https://example.com"},
        )

        self.assertEqual(
            allowed.headers["Access-Control-Allow-Origin"],
            "http://localhost:5173",
        )
        self.assertNotIn("Access-Control-Allow-Origin", disallowed.headers)

    def test_cors_preflight_allows_frame_and_session_headers(self):
        response = self.client.options(
            "/hand-position",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,x-session-id",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.headers["Access-Control-Allow-Origin"],
            "http://localhost:5173",
        )
        allowed_headers = response.headers["Access-Control-Allow-Headers"].lower()
        self.assertIn("content-type", allowed_headers)
        self.assertIn("x-session-id", allowed_headers)


if __name__ == "__main__":
    unittest.main()
