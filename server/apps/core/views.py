"""
Core API v1 foundation views (configuration and infrastructure readiness metadata).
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
    Non-blocking API v1 foundation health endpoint.

    Reports PostgreSQL & Supabase Storage environment presence without opening
    network sockets or exposing any secrets.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Health'],
        summary='Service runtime and cloud infrastructure configuration check',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request) -> Response:
        db_cfg = settings.DATABASES.get('default', {})
        db_configured = bool(db_cfg.get('NAME') and db_cfg.get('USER') and db_cfg.get('HOST'))
        storage_configured = bool(
            getattr(settings, 'SUPABASE_URL', '')
            and getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '')
        )
        default_storage = settings.STORAGES.get('default', {}).get('BACKEND')

        return Response(
            {
                'status': 'ok',
                'service': 'wholesale-distribution-backend',
                'apiVersion': 'v1',
                'djangoVersion': django.get_version(),
                'debug': settings.DEBUG,
                'timezone': settings.TIME_ZONE,
                'databaseEngine': db_cfg.get('ENGINE'),
                'databaseSslMode': db_cfg.get('OPTIONS', {}).get('sslmode'),
                'databaseEnvConfigured': db_configured,
                'storageBackend': default_storage,
                'supabaseStorageConfigured': storage_configured,
                'privateBucket': getattr(settings, 'SUPABASE_STORAGE_BUCKET_PRIVATE', ''),
                'publicBucket': getattr(settings, 'SUPABASE_STORAGE_BUCKET_PUBLIC', ''),
            }
        )
