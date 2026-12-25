import os
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "foundation.settings")
django = get_asgi_application()

# Initialize the SDK's service models once per ASGI worker before serving requests.
if os.environ.get("OBJECT_SECRET"):
    from campus.object_store import app_client
    app_client()


async def application(scope, receive, send):
    if (scope["type"] == "http" and scope["method"] == "GET"
            and scope["path"] == "/api/v1/portal/events/"):
        from campus.streams import hub
        message = await receive()
        if message["type"] == "http.disconnect":
            return
        if message.get("more_body") or message.get("body"):
            await send({"type": "http.response.start", "status": 400, "headers": []})
            await send({"type": "http.response.body", "body": b""})
            return
        return await hub.stream(scope, receive, send)
    return await django(scope, receive, send)
