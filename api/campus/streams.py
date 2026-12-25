"""Authenticated SSE with one Redis subscription per ASGI worker."""
import asyncio
import io
import logging
import random
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from asgiref.sync import sync_to_async
from django.conf import settings
from django.core.handlers.asgi import ASGIRequest
from django.core.handlers.base import BaseHandler
from redis.asyncio import Redis

from accounts.models import Role
from .student_checks import StudentChecks
from .live import topic

log = logging.getLogger(__name__)
handler = BaseHandler()
handler.load_middleware(is_async=False)


# Keep capacity for interactive reads during waves of session revalidation.
pool_size = settings.DATABASES["default"]["OPTIONS"].get("pool", {}).get("max_size", 8)
checks = ThreadPoolExecutor(max_workers=max(1, pool_size // 2), thread_name_prefix="stream-auth")


@sync_to_async(thread_sensitive=False, executor=checks)
def authorize(scope, student=None):
    # Finish the full Django middleware lifecycle before holding a socket.
    request = ASGIRequest(scope.copy(), io.BytesIO())
    response = handler.get_response(request)
    try:
        if (student is not None and response.status_code == 204 and
                getattr(request, "stream_topic", None) and request.actor.user_type == Role.STUDENT):
            student.append((request.session.session_key, request.user.pk))
        return getattr(request, "stream_topic", None) if response.status_code == 204 else None
    finally:
        response.close()


class Hub:
    def __init__(self):
        self.students = StudentChecks(checks)
        self.channels = defaultdict(dict)
        self.ready = asyncio.Event()
        self.task = None

    async def listen(self):
        while True:
            try:
                async with Redis.from_url(settings.CACHES["default"]["LOCATION"],
                                          socket_connect_timeout=2) as redis:
                    async with redis.pubsub() as sub:
                        await sub.psubscribe(topic("*"))
                        async for msg in sub.listen():
                            if msg["type"] == "psubscribe":
                                self.ready.set()
                            elif msg["type"] == "pmessage":
                                value = msg["data"]
                                if value not in (b"Notice", b"Assignment", b"Resource"):
                                    value = b"refresh"
                                for signal, pending in self.channels.get(msg["channel"], {}).items():
                                    pending.add(value)
                                    signal.set()
            except Exception:
                log.exception("Dashboard subscription interrupted")
            self.ready.clear()
            for group in self.channels.values():
                for signal, pending in group.items():
                    pending.add(None)
                    signal.set()
            await asyncio.sleep(2)

    async def stream(self, scope, receive, send):
        if not self.task or self.task.done():
            self.task = asyncio.create_task(self.listen())
        student = []
        channel = await authorize(scope, student)
        status = 403
        if channel:
            try:
                await asyncio.wait_for(self.ready.wait(), 3)
                status = 200
            except TimeoutError:
                status = 503
        await send({"type": "http.response.start", "status": status, "headers": [
            (b"content-type", b"text/event-stream"), (b"cache-control", b"private, no-store"),
            (b"x-content-type-options", b"nosniff"), (b"x-accel-buffering", b"no")]})
        if status != 200:
            await send({"type": "http.response.body", "body": b""})
            return

        key = channel.encode()
        pending, signal = set(), asyncio.Event()
        self.channels[key][signal] = pending
        loop = asyncio.get_running_loop()
        check = loop.time() + random.uniform(90, 100)
        disconnected = asyncio.create_task(receive())
        wake = asyncio.create_task(signal.wait())
        try:
            body = b"retry: 5000\ndata: refresh\n\n"
            while not disconnected.done():
                await send({"type": "http.response.body", "body": body, "more_body": True})
                await asyncio.wait((disconnected, wake), timeout=15, return_when=asyncio.FIRST_COMPLETED)
                if disconnected.done() or None in pending:
                    break
                if loop.time() >= check:
                    if student:
                        if not await self.students.check(student[0]):
                            break
                    elif await authorize(scope) != channel:
                        break
                    check = loop.time() + random.uniform(90, 100)
                if wake.done():
                    if None in pending:
                        break
                    body = b"".join(b"data: " + value + b"\n\n" for value in pending)
                    pending.clear()
                    signal.clear()
                    wake = asyncio.create_task(signal.wait())
                else:
                    body = b": heartbeat\n\n"
        finally:
            disconnected.cancel()
            wake.cancel()
            del self.channels[key][signal]
            if not self.channels[key]:
                del self.channels[key]
        if not disconnected.done():
            await send({"type": "http.response.body", "body": b""})


hub = Hub()

