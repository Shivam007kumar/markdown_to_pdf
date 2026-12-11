import json
import unittest
from unittest.mock import MagicMock, patch

import health_check


def response(status, data):
    result = MagicMock(status=status)
    result.__enter__.return_value = result
    result.read.return_value = json.dumps(data).encode()
    return result


class ShareCheckTests(unittest.TestCase):
    @patch("health_check.urllib.request.urlopen")
    def test_created_then_fetch(self, request):
        def handle(req, timeout):
            if req.get_method() == "POST":
                self.assertEqual(req.full_url, health_check.API_URL + "/share")
                self.payload = json.loads(req.data)
                return response(201, {"id": "abc123XYZ789"})
            self.assertEqual(req.full_url, health_check.API_URL + "/share/abc123XYZ789")
            return response(200, self.payload)

        request.side_effect = handle
        self.assertEqual(health_check.check_share_roundtrip(), [])
        self.assertEqual(request.call_count, 2)

    @patch("health_check.urllib.request.urlopen")
    def test_unexpected_status_stops_before_fetch(self, request):
        request.return_value = response(202, {})
        self.assertEqual(health_check.check_share_roundtrip(), ["POST /share returned status 202"])
        request.assert_called_once()

    @patch("health_check.urllib.request.urlopen")
    def test_corrupt_share_fails(self, request):
        request.side_effect = [response(201, {"id": "abc123XYZ789"}),
                               response(200, {"title": "Health Check Title", "markdown": "wrong"})]
        errors = health_check.check_share_roundtrip()
        self.assertIn("markdown mismatch", errors[0])
