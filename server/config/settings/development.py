"""
Development settings for local Windows backend engineering.
"""

from decouple import Csv

from .base import *  # noqa: F401, F403
from .base import config

# Explicit local-only fallback avoids forcing manual .env creation just to run
# `manage.py check`, while never reusing this value in production.
SECRET_KEY = config(
    'DJANGO_SECRET_KEY',
    default='dev-only-insecure-secret-key-configure-in-env',
)

DEBUG = config('DJANGO_DEBUG', default=True, cast=bool)

ALLOWED_HOSTS = config(
    'DJANGO_ALLOWED_HOSTS',
    default='localhost,127.0.0.1',
    cast=Csv(),
)

# Allow synchronous in-process Celery task execution during dev if configured
CELERY_TASK_ALWAYS_EAGER = config('CELERY_TASK_ALWAYS_EAGER', default=False, cast=bool)

# Enable unauthenticated OpenAPI schema & Swagger UI browsing in local development
SPECTACULAR_SETTINGS = {
    **SPECTACULAR_SETTINGS,  # noqa: F405
    'SERVE_PERMISSIONS': ['rest_framework.permissions.AllowAny'],
}
