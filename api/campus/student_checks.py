"""Recheck existing student streams in small batches without caching permissions."""
import asyncio
import logging
from uuid import UUID

from django.conf import settings
from django.contrib.auth import BACKEND_SESSION_KEY, HASH_SESSION_KEY, SESSION_KEY
from django.contrib.sessions.backends.db import SessionStore
from django.contrib.sessions.models import Session
from django.db import close_old_connections
from django.utils import timezone
from django.utils.crypto import constant_time_compare

from accounts.access import matching_profile
from accounts.models import Grant, Profile, Role

logger = logging.getLogger(__name__)


def valid_students(keys):
    try:
        decoder = SessionStore()
        sessions = {}
        for key, raw in Session.objects.filter(
            session_key__in=keys, expire_date__gt=timezone.now()
        ).values_list("session_key", "session_data"):
            data = decoder.decode(raw)
            if data.get(BACKEND_SESSION_KEY) not in settings.AUTHENTICATION_BACKENDS:
                continue
            try:
                uid = UUID(data[SESSION_KEY])
            except (TypeError, KeyError, ValueError, AttributeError):
                continue
            sessions.setdefault(uid, []).append((key, data))
        grants = {}
        for uid, role in Grant.objects.filter(user_id__in=sessions).values_list("user_id", "role"):
            grants.setdefault(uid, []).append(role)
        valid = set()
        profiles = Profile.objects.filter(
            user_id__in=sessions, user_type=Role.STUDENT, is_approved=True, user__is_active=True
        ).select_related("user", "student", "teacher")
        for profile in profiles:
            user = profile.user
            if not user.email or user.email != user.verified_email:
                continue
            if not matching_profile(profile, grants.get(user.pk, [])):
                continue
            for key, data in sessions[user.pk]:
                if (user.session_generation == data.get("generation") and
                        constant_time_compare(user.get_session_auth_hash(), data.get(HASH_SESSION_KEY, ""))):
                    valid.add((key, user.pk))
        return valid
    finally:
        close_old_connections()


class StudentChecks:
    def __init__(self, executor):
        self.executor = executor
        self.pending = []

    async def check(self, identity):
        future = asyncio.get_running_loop().create_future()
        self.pending.append((identity, future))
        if len(self.pending) == 1:
            asyncio.create_task(self.flush())
        return await future

    async def flush(self):
        await asyncio.sleep(.5)
        batch, self.pending = self.pending, []
        for i in range(0, len(batch), 256):
            group = batch[i:i+256]
            keys = [identity[0] for identity, _ in group]
            try:
                valid = await asyncio.get_running_loop().run_in_executor(self.executor, valid_students, keys)
            except Exception:
                logger.exception("Student stream check failed")
                valid = set()
            for identity, future in group:
                if not future.done():
                    future.set_result(identity in valid)
