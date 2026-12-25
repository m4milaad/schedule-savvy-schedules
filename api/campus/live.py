"""Wake authenticated dashboards after commit. The stream carries no notification contents."""
from functools import lru_cache

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from redis import Redis


def topic(uid):
    return f"acadex:{settings.ENVIRONMENT}:notifications:{uid}"


@lru_cache(maxsize=1)
def publisher():
    return Redis.from_url(settings.CACHES["default"]["LOCATION"], socket_timeout=1, socket_connect_timeout=1)


def wake(events):
    invalidate([event.user_id for event in events], "refresh")


def invalidate(users, kind):
    if not users:
        return
    def publish():
        with publisher().pipeline(transaction=False) as batch:
            for uid in users:
                batch.publish(topic(uid), kind)
            batch.execute()
    transaction.on_commit(publish, robust=True)


def events(request):
    from .views import CampusAccess
    if request.method != "GET" or not hasattr(request, "scope"):
        return HttpResponse(status=204)
    with transaction.atomic():
        if not CampusAccess().has_permission(request, None):
            return HttpResponse(status=403)
        request.stream_topic = topic(request.user.pk)
    return HttpResponse(status=204)
