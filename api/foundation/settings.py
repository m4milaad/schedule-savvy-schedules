"""Separate app registry and database from the unversioned preview."""
import os
from decimal import Decimal
from pathlib import Path
from ipaddress import ip_address
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

ENVIRONMENT = os.environ["ACADEX_ENV"]
if ENVIRONMENT not in {"development", "test", "staging", "production"}:
    raise ImproperlyConfigured("Unknown ACADEX_ENV")
SECURE = ENVIRONMENT in {"staging", "production"}
# The address people open. Links in mail use it, and it is the one extra origin allowed to send forms.
FRONTEND_URL = (os.environ["ACADEX_SITE_URL"].rstrip("/") if SECURE else
                "http://127.0.0.1:" + ("8093" if os.getenv("CAMPUS_PORTAL") == "1" else "8080"))
if SECURE and not FRONTEND_URL.startswith("https://"):
    raise ImproperlyConfigured("ACADEX_SITE_URL must start with https://")
CSRF_TRUSTED_ORIGINS = [FRONTEND_URL] if SECURE else []


def secret(name):
    filename = os.getenv(name + "_FILE")
    if filename:
        if name in os.environ:
            raise ImproperlyConfigured(f"Ambiguous secret source for {name}")
        value = Path(filename).read_text().rstrip("\r\n")
    else:
        value = os.environ[name]
    if not value:
        raise ImproperlyConfigured(f"Missing secret for {name}")
    return value


SECRET_KEY = secret("SECRET_KEY")
OBJECT_SECRET = secret("OBJECT_SECRET") if os.getenv("OBJECT_SECRET") or os.getenv("OBJECT_SECRET_FILE") else None
CLEANER_SECRET = os.getenv("CLEANER_SECRET")  # only the worker may delete stored files
UPLOAD_KEY = secret("UPLOAD_KEY") if "UPLOAD_KEY" in os.environ or "UPLOAD_KEY_FILE" in os.environ else None
if SECURE and (len(SECRET_KEY) < 50 or len(set(SECRET_KEY)) < 5 or SECRET_KEY.startswith("django-insecure-")):
    raise ImproperlyConfigured("Supply a strong deployment-specific key")
COMPOSE_EDGE = os.getenv("ACADEX_COMPOSE_EDGE") == "1"
TRUSTED_PROXIES = {str(ip_address(ip)) for ip in os.getenv("ACADEX_PROXY_IPS", "").split(",") if ip}
# Containers check their own health on localhost.
ALLOWED_HOSTS = [*os.environ["ACADEX_HOSTS"].split(","), "localhost", "127.0.0.1"] if SECURE else ["localhost", "127.0.0.1"]
if "*" in ALLOWED_HOSTS or not SECRET_KEY:
    raise ImproperlyConfigured("Supply an explicit host list and a secret key")
DEBUG = False
ROOT_URLCONF = "foundation.urls"
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True}]
USE_TZ = True
TIME_ZONE = "Asia/Kolkata"
AUTH_USER_MODEL = "accounts.User"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
INSTALLED_APPS = [
    "django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions",
    "rest_framework", "drf_spectacular", "accounts", "examinations",
    "identity", "django_otp", "django_otp.plugins.otp_totp",
    "campus",
]
MIDDLEWARE = [
    "identity.middleware.ProxyBoundary",
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django_otp.middleware.OTPMiddleware",
    "identity.middleware.Assurance",
]
SESSION_COOKIE_NAME = "acadex_v1_session"
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_NAME = "acadex_v1_csrf"
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = SECURE
SESSION_COOKIE_AGE = 3600
CSRF_FAILURE_VIEW = "identity.middleware.csrf_failure"
# Keep previously issued Django hashes readable during the upgrade.
PASSWORD_HASHERS = [
    "identity.hashers.CampusArgon2",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
]
DATA_UPLOAD_MAX_NUMBER_FILES = 1
DATA_UPLOAD_MAX_NUMBER_FIELDS = 500
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation." + name, "OPTIONS": options}
    for name, options in [
        ("MinimumLengthValidator", {"min_length": 15}),
        ("CommonPasswordValidator", {}), ("NumericPasswordValidator", {}),
        ("UserAttributeSimilarityValidator", {}),
    ]
]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
if ENVIRONMENT == "development":
    EMAIL_BACKEND = "django.core.mail.backends.filebased.EmailBackend"
    EMAIL_FILE_PATH = "/tmp/acadex-mail"
    if os.getenv("CAMPUS_LOCAL") == "1":
        EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
        EMAIL_HOST = "mailpit"
        EMAIL_PORT = 1025
        EMAIL_TIMEOUT = 5
elif SECURE:
    # Only the workers get these. Every other process sends no mail.
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST = os.getenv("SMTP_HOST", "")
    EMAIL_PORT = int(os.getenv("SMTP_PORT") or 587)
    EMAIL_HOST_USER = os.getenv("SMTP_USER", "")
    EMAIL_HOST_PASSWORD = os.getenv("SMTP_PASSWORD", "")
    EMAIL_USE_SSL = EMAIL_PORT == 465
    EMAIL_USE_TLS = not EMAIL_USE_SSL
    EMAIL_TIMEOUT = 15
DEFAULT_FROM_EMAIL = os.getenv("MAIL_FROM") or "acadex@example.invalid"
# Security alerts need a real mail server, or the test mailbox.
ALERT_MAIL = ENVIRONMENT == "test" or (SECURE and bool(EMAIL_HOST)) or (
    not SECURE and os.getenv("CAMPUS_LOCAL") == "1")
# Phone notifications. The API only needs to know that they are on; the worker holds the Firebase key.
PUSH = os.getenv("ACADEX_PUSH") == "1"
LIBRARY_LATE_FEE = Decimal(os.getenv("LIBRARY_LATE_FEE") or "1")  # rupees for each day a book is late
FCM_SERVICE_ACCOUNT = os.getenv("FCM_SERVICE_ACCOUNT", "")
SESSION_COOKIE_SAMESITE = "Lax"
SECURE_SSL_REDIRECT = SECURE
SECURE_REDIRECT_EXEMPT = [r"^api/v1/health/$"]
SECURE_HSTS_SECONDS = 31536000 if SECURE else 0
# Subdomain-wide HSTS and preload require separate domain-owner decisions.
SECURE_HSTS_INCLUDE_SUBDOMAINS = SECURE and os.getenv("HSTS_SUBDOMAINS") == "1"
SECURE_HSTS_PRELOAD = SECURE_HSTS_INCLUDE_SUBDOMAINS and os.getenv("HSTS_PRELOAD") == "1"
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql", "HOST": os.environ["DB_HOST"],
    "NAME": os.environ["DB_NAME"], "USER": os.environ["DB_USER"],
    "PASSWORD": secret("DB_PASSWORD"),
    "OPTIONS": {"connect_timeout": 4, **({"sslmode": os.getenv("DB_SSLMODE") or "verify-full"} if SECURE else {})},
}}
if os.getenv("DB_POOL_SIZE"):
    DATABASES["default"]["OPTIONS"]["pool"] = {
        "min_size": 1, "max_size": int(os.environ["DB_POOL_SIZE"]),
        "timeout": 4, "max_idle": 60,
    }
CACHES = {"default": {
    "BACKEND": "django.core.cache.backends.redis.RedisCache",
    "LOCATION": secret("CACHE_URL"), "KEY_PREFIX": "acadex:v1:" + ENVIRONMENT,
    "TIMEOUT": 60, "OPTIONS": {"socket_connect_timeout": 1, "socket_timeout": 1},
}}
BROKER_URL = secret("BROKER_URL")
cache_endpoint, broker_endpoint = (urlsplit(url) for url in (CACHES["default"]["LOCATION"], BROKER_URL))
if not cache_endpoint.hostname or not broker_endpoint.hostname or (
    (cache_endpoint.hostname, cache_endpoint.port or 6379) ==
    (broker_endpoint.hostname, broker_endpoint.port or 6379)
):
    raise ImproperlyConfigured("Dedicated broker required")
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ["foundation.access.AcademicAccess"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "foundation.errors.api_exception",
    "DEFAULT_PAGINATION_CLASS": "foundation.pagination.Pages",
    "PAGE_SIZE": 25,
}
SPECTACULAR_SETTINGS = {
    "TITLE": "Acadex API", "VERSION": "1.1.0", "SERVE_INCLUDE_SCHEMA": False,
    "SERVE_PERMISSIONS": ["rest_framework.permissions.IsAuthenticated"],
}
