import asyncio
from unittest.mock import AsyncMock, patch

from asgiref.sync import async_to_sync
from django.conf import settings
from django.test import SimpleTestCase, TransactionTestCase

from .live import topic
from .streams import Hub, authorize
from .student_checks import valid_students
from .tests import MatrixClient, roster


class StreamPermissions(TransactionTestCase):
    client_class = MatrixClient

    def test_batched_student_checks_disallow_expired_and_revoked_sessions(self):
        from django.contrib.sessions.models import Session
        from django.utils import timezone
        from accounts.models import Grant

        roster(self)
        user = self.people["student"].user
        self.client.force_login(user)
        key = self.client.session.session_key
        sample = [key, "missing"]
        self.assertEqual(valid_students(sample), {(key, user.pk)})
        user.session_generation += 1
        user.save()
        self.assertFalse(valid_students(sample))
        user.session_generation -= 1
        user.save()
        profile = self.people["student"]
        profile.is_approved = False
        profile.save()
        self.assertFalse(valid_students(sample))
        profile.is_approved = True
        profile.save()
        self.assertEqual(valid_students(sample), {(key, user.pk)})
        Session.objects.filter(pk=key).update(expire_date=timezone.now())
        self.assertFalse(valid_students(sample))
        self.client.force_login(user)
        Grant.objects.filter(user=user).delete()
        self.assertFalse(valid_students([self.client.session.session_key]))

    def test_stream_checks_session_and_approval_on_revalidation(self):
        roster(self)
        scope = dict(type="http", method="GET", path="/api/v1/portal/events/",
                     headers=[(b"host", b"localhost")], query_string=b"")
        check = async_to_sync(authorize)
        self.assertIsNone(check(scope))
        profile = self.people["student"]
        self.client.force_login(profile.user)
        cookie = self.client.cookies[settings.SESSION_COOKIE_NAME].OutputString(attrs=[])
        scope["headers"].append((b"cookie", cookie.encode()))
        self.assertEqual(check(scope), topic(profile.user_id))
        profile.is_approved = False
        profile.save(update_fields=["is_approved"])
        self.assertIsNone(check(scope))


class StreamDelivery(SimpleTestCase):
    async def test_disconnect_releases_only_its_own_subscription(self):
        hub = Hub()
        hub.ready.set()
        hub.task = asyncio.current_task()
        first, second = asyncio.Event(), asyncio.Event()
        with patch("campus.streams.authorize", new=AsyncMock(return_value="one")):
            a = asyncio.create_task(hub.stream({}, first.wait, AsyncMock()))
            b = asyncio.create_task(hub.stream({}, second.wait, AsyncMock()))
            async with asyncio.timeout(3):
                while len(hub.channels.get(b"one", {})) != 2:
                    await asyncio.sleep(.01)
                first.set()
                await a
                self.assertEqual(len(hub.channels[b"one"]), 1)
                second.set()
                await b
                self.assertFalse(hub.channels)
