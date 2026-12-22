"""
Production settings for the Wholesale & Distribution SaaS backend.

All secrets, hosts, and database parameters are mandatory environment variables.
"""

from urllib.parse import urlparse

from decouple import Csv

from shared.utilities.email import build_email_settings

from .base import *  # noqa: F401, F403
from .base import LOGGING, SPECTACULAR_SETTINGS, STORAGES, config


def _dedupe_preserving_order(values: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        item = str(value or '').strip()
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _extract_origin(raw_url: str) -> str:
    parsed = urlparse(str(raw_url or '').strip())
    if parsed.scheme in ('http', 'https') and parsed.netloc:
        return f'{parsed.scheme}://{parsed.netloc}'
    return ''


def _vercel_system_hosts() -> list[str]:
    if not config('VERCEL', default=False, cast=bool):
        return []
    hosts: list[str] = []
    for key in ('VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_BRANCH_URL', 'VERCEL_URL'):
        raw = str(config(key, default='') or '').strip()
        if raw:
            hosts.append(raw.removeprefix('https://').removeprefix('http://').split('/')[0])
    return _dedupe_preserving_order(hosts)


SECRET_KEY = config('DJANGO_SECRET_KEY')

DEBUG = False

# Trust HTTPS forwarding headers from Vercel's edge proxy.
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
USE_X_FORWARDED_HOST = True

FRONTEND_BASE_URL = str(config('FRONTEND_BASE_URL') or '').strip().rstrip('/')
_frontend_origin = _extract_origin(FRONTEND_BASE_URL)
_vercel_hosts = _vercel_system_hosts()
_vercel_origins = [f'https://{host}' for host in _vercel_hosts]

ALLOWED_HOSTS = _dedupe_preserving_order(
    [
        *config('DJANGO_ALLOWED_HOSTS', cast=Csv()),
        *_vercel_hosts,
    ]
)

CORS_ALLOWED_ORIGINS = _dedupe_preserving_order(
    [
        *config('CORS_ALLOWED_ORIGINS', default='', cast=Csv()),
        *([_frontend_origin] if _frontend_origin else []),
        *_vercel_origins,
    ]
)

CSRF_TRUSTED_ORIGINS = _dedupe_preserving_order(
    [
        *config('CSRF_TRUSTED_ORIGINS', default='', cast=Csv()),
        *([_frontend_origin] if _frontend_origin else []),
        *_vercel_origins,
    ]
)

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

# Compressed static asset storage served via Vercel CDN and WhiteNoise fallback
STORAGES = {
    **STORAGES,
    'staticfiles': {
        'BACKEND': config(
            'DJANGO_STATICFILES_STORAGE',
            default='whitenoise.storage.CompressedManifestStaticFilesStorage',
        ),
    },
}

# Restrict OpenAPI schema & interactive docs to Django staff in production
SPECTACULAR_SETTINGS = {
    **SPECTACULAR_SETTINGS,
    'SERVE_PERMISSIONS': ['rest_framework.permissions.IsAdminUser'],
}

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

# Serverless stdout/stderr logging (never writes files inside read-only function images)
LOGGING = {
    **LOGGING,
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': config('DJANGO_LOG_LEVEL', default='INFO'),
            'propagate': False,
        },
        'django.request': {
            'handlers': ['console'],
            'level': 'WARNING',
            'propagate': False,
        },
        'django.security': {
            'handlers': ['console'],
            'level': 'WARNING',
            'propagate': False,
        },
        'apps': {
            'handlers': ['console'],
            'level': config('DJANGO_APP_LOG_LEVEL', default='INFO'),
            'propagate': False,
        },
    },
}
