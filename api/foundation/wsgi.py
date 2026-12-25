import os
from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "foundation.settings")
application = get_wsgi_application()

# Initialize the SDK's service models once per worker before serving requests.
if os.environ.get("OBJECT_SECRET"):
    from campus.object_store import app_client
    app_client()
