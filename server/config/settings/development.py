"""
Development settings for local Windows backend engineering.
"""

from decouple import Csv

from shared.utilities.email import build_email_settings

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

# Development email settings: defaults to SMTP from server/.env (or explicit DJANGO_EMAIL_BACKEND)
_DEV_EMAIL_CFG = build_email_settings(config, production=False)
EMAIL_BACKEND = _DEV_EMAIL_CFG['EMAIL_BACKEND']
EMAIL_HOST = _DEV_EMAIL_CFG['EMAIL_HOST']
EMAIL_PORT = _DEV_EMAIL_CFG['EMAIL_PORT']
EMAIL_HOST_USER = _DEV_EMAIL_CFG['EMAIL_HOST_USER']
EMAIL_HOST_PASSWORD = _DEV_EMAIL_CFG['EMAIL_HOST_PASSWORD']
EMAIL_USE_TLS = _DEV_EMAIL_CFG['EMAIL_USE_TLS']
EMAIL_USE_SSL = _DEV_EMAIL_CFG['EMAIL_USE_SSL']
EMAIL_TIMEOUT = _DEV_EMAIL_CFG['EMAIL_TIMEOUT']
DEFAULT_FROM_NAME = _DEV_EMAIL_CFG['DEFAULT_FROM_NAME']
DEFAULT_FROM_EMAIL = _DEV_EMAIL_CFG['DEFAULT_FROM_EMAIL']
SERVER_EMAIL = _DEV_EMAIL_CFG['SERVER_EMAIL']

# Allow synchronous in-process Celery task execution during dev if configured
CELERY_TASK_ALWAYS_EAGER = config('CELERY_TASK_ALWAYS_EAGER', default=False, cast=bool)

# Enable unauthenticated OpenAPI schema & Swagger UI browsing in local development
SPECTACULAR_SETTINGS = {
    **SPECTACULAR_SETTINGS,  # noqa: F405
    'SERVE_PERMISSIONS': ['rest_framework.permissions.AllowAny'],
}
