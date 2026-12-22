"""
HttpOnly JWT cookie helpers (Refresh tokens are NEVER exposed to JavaScript).
"""

from datetime import timedelta

from django.conf import settings
from django.middleware.csrf import get_token
from rest_framework.request import Request
from rest_framework.response import Response


def set_auth_cookies(
    request: Request,
    response: Response,
    access_token: str,
    refresh_token: str,
    remember_me: bool = True,
) -> None:
    access_cookie = getattr(settings, 'JWT_AUTH_ACCESS_COOKIE', 'vantix_access')
    refresh_cookie = getattr(settings, 'JWT_AUTH_REFRESH_COOKIE', 'vantix_refresh')
    secure = not settings.DEBUG
    samesite = getattr(settings, 'JWT_AUTH_COOKIE_SAMESITE', 'Lax')

    access_lifetime: timedelta = settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME']
    refresh_lifetime: timedelta = settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME']

    response.set_cookie(
        key=access_cookie,
        value=access_token,
        max_age=int(access_lifetime.total_seconds()),
        httponly=True,
        secure=secure,
        samesite=samesite,
        path='/api/v1/',
    )
    response.set_cookie(
        key=refresh_cookie,
        value=refresh_token,
        max_age=int(refresh_lifetime.total_seconds()) if remember_me else None,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path='/api/v1/auth/',
    )
    # Issue CSRF cookie alongside cookie-backed JWT session so unsafe requests can send X-CSRFToken
    get_token(request)


def clear_auth_cookies(response: Response) -> None:
    access_cookie = getattr(settings, 'JWT_AUTH_ACCESS_COOKIE', 'vantix_access')
    refresh_cookie = getattr(settings, 'JWT_AUTH_REFRESH_COOKIE', 'vantix_refresh')
    samesite = getattr(settings, 'JWT_AUTH_COOKIE_SAMESITE', 'Lax')
    response.delete_cookie(access_cookie, path='/api/v1/', samesite=samesite)
    response.delete_cookie(refresh_cookie, path='/api/v1/auth/', samesite=samesite)
