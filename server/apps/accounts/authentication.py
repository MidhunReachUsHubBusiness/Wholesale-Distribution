"""
Dual-strategy SimpleJWT Authentication supporting:
1. HttpOnly Cookie + CSRF token (recommended browser default matching VITE_AUTH_TOKEN_STRATEGY=cookie).
2. In-memory Authorization: Bearer <token> header (matching VITE_AUTH_TOKEN_STRATEGY=memory).
"""

from typing import Optional

from django.conf import settings
from rest_framework.authentication import CSRFCheck
from rest_framework.exceptions import PermissionDenied
from rest_framework.request import Request
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.tokens import Token


def _enforce_csrf(request: Request) -> None:
    check = CSRFCheck(lambda req: None)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise PermissionDenied(f'CSRF Failed: {reason}')


class CookieOrHeaderJWTAuthentication(JWTAuthentication):
    """
    Authenticates via Authorization Bearer header when present; otherwise falls
    back to the server-set HttpOnly access cookie and enforces CSRF on unsafe verbs.
    """

    def authenticate(self, request: Request) -> Optional[tuple[object, Token]]:
        header = self.get_header(request)
        if header is not None:
            raw_token = self.get_raw_token(header)
            if raw_token is None:
                return None
            validated_token = self.get_validated_token(raw_token)
            user = self.get_user(validated_token)
            return user, validated_token

        cookie_name = getattr(settings, 'JWT_AUTH_ACCESS_COOKIE', 'vantix_access')
        cookie_token = request.COOKIES.get(cookie_name)
        if not cookie_token:
            return None

        if request.method not in ('GET', 'HEAD', 'OPTIONS', 'TRACE'):
            _enforce_csrf(request)

        try:
            validated_token = self.get_validated_token(cookie_token.encode('utf-8'))
        except InvalidToken:
            return None

        user = self.get_user(validated_token)
        return user, validated_token
