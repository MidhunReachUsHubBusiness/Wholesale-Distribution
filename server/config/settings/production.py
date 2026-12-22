"""
Production settings for the Wholesale & Distribution SaaS backend.

All secrets, hosts, and database parameters are mandatory environment variables.
"""

from decouple import Csv

from shared.utilities.email import build_email_settings

from .base import *  # noqa: F401, F403
from .base import config

SECRET_KEY = config('DJANGO_SECRET_KEY')

DEBUG = False

ALLOWED_HOSTS = config('DJANGO_ALLOWED_HOSTS', cast=Csv())

# Production transactional SMTP enforcement (disallows console/dummy/locmem backends)
_PROD_EMAIL_CFG = build_email_settings(config, production=True)
EMAIL_BACKEND = _PROD_EMAIL_CFG['EMAIL_BACKEND']
EMAIL_HOST = _PROD_EMAIL_CFG['EMAIL_HOST']
EMAIL_PORT = _PROD_EMAIL_CFG['EMAIL_PORT']
EMAIL_HOST_USER = _PROD_EMAIL_CFG['EMAIL_HOST_USER']
EMAIL_HOST_PASSWORD = _PROD_EMAIL_CFG['EMAIL_HOST_PASSWORD']
EMAIL_USE_TLS = _PROD_EMAIL_CFG['EMAIL_USE_TLS']
EMAIL_USE_SSL = _PROD_EMAIL_CFG['EMAIL_USE_SSL']
EMAIL_TIMEOUT = _PROD_EMAIL_CFG['EMAIL_TIMEOUT']
DEFAULT_FROM_NAME = _PROD_EMAIL_CFG['DEFAULT_FROM_NAME']
DEFAULT_FROM_EMAIL = _PROD_EMAIL_CFG['DEFAULT_FROM_EMAIL']
SERVER_EMAIL = _PROD_EMAIL_CFG['SERVER_EMAIL']
FRONTEND_BASE_URL = str(config('FRONTEND_BASE_URL') or '').strip().rstrip('/')

# HTTPS & Browser Cookie Security
SECURE_SSL_REDIRECT = config('DJANGO_SECURE_SSL_REDIRECT', default=True, cast=bool)
SESSION_COOKIE_SECURE = config('DJANGO_SESSION_COOKIE_SECURE', default=True, cast=bool)
CSRF_COOKIE_SECURE = config('DJANGO_CSRF_COOKIE_SECURE', default=True, cast=bool)
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SAMESITE = 'Lax'
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_HSTS_SECONDS = config('DJANGO_SECURE_HSTS_SECONDS', default=31536000, cast=int)
SECURE_HSTS_INCLUDE_SUBDOMAINS = config(
    'DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS',
    default=True,
    cast=bool,
)
SECURE_HSTS_PRELOAD = config('DJANGO_SECURE_HSTS_PRELOAD', default=True, cast=bool)
X_FRAME_OPTIONS = 'DENY'
