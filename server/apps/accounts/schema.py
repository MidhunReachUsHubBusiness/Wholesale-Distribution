"""
drf-spectacular OpenAPI extension for dual Cookie + Bearer JWT authentication.
"""

from django.conf import settings
from drf_spectacular.extensions import OpenApiAuthenticationExtension


class CookieOrHeaderJWTAuthenticationScheme(OpenApiAuthenticationExtension):
    target_class = 'apps.accounts.authentication.CookieOrHeaderJWTAuthentication'
    name = ['jwtBearerAuth', 'jwtCookieAuth']

    def get_security_definition(self, auto_schema):
        access_cookie = getattr(settings, 'JWT_AUTH_ACCESS_COOKIE', 'vantix_access')
        return [
            {
                'type': 'http',
                'scheme': 'bearer',
                'bearerFormat': 'JWT',
                'description': 'In-memory Bearer JWT header when VITE_AUTH_TOKEN_STRATEGY=memory.',
            },
            {
                'type': 'apiKey',
                'in': 'cookie',
                'name': access_cookie,
                'description': 'HttpOnly JWT access cookie paired with X-CSRFToken.',
            },
        ]
