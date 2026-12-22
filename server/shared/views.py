"""
Core API foundation views (health and readiness endpoints).
"""

import django
from django.conf import settings
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthCheckView(APIView):
    """
    Application configuration & runtime health endpoint.

    Does not probe or fake database readiness when PostgreSQL is unconfigured.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Health'],
        summary='Service runtime health check',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request) -> Response:
        db_cfg = settings.DATABASES.get('default', {})
        db_configured = bool(db_cfg.get('NAME') and db_cfg.get('USER'))
        return Response(
            {
                'status': 'ok',
                'service': 'wholesale-distribution-backend',
                'djangoVersion': django.get_version(),
                'debug': settings.DEBUG,
                'timezone': settings.TIME_ZONE,
                'databaseEngine': db_cfg.get('ENGINE'),
                'databaseEnvConfigured': db_configured,
            }
        )
