from unittest import TestCase
from unittest.mock import Mock, patch

from .signin import application


class SigninBoundary(TestCase):
    @patch("foundation.signin.django")
    def test_only_shared_login_and_health_are_routed(self, django):
        start = Mock()
        for path in ("/api/v1/portal/session/", "/api/v1/auth/reset/", "/admin/", ""):
            self.assertEqual(application({"PATH_INFO": path}, start), [b""])
            start.assert_called_with("404 Not Found", [("Content-Length", "0")])
        django.assert_not_called()
        for path in ("/api/v1/auth/login/", "/api/v1/health/"):
            request = {"PATH_INFO": path}
            self.assertIs(application(request, start), django.return_value)
            django.assert_called_with(request, start)
