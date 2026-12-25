"""Optional, fast offline test runner. Compose tests use actual PostgreSQL and Redis."""
import os

os.environ.setdefault("SECRET_KEY", "test-only")
os.environ.setdefault("DB_PASSWORD", "")
from .settings import *  # noqa: E402,F403

DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
