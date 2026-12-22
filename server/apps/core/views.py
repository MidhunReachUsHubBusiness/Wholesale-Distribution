"""
Core API v1 views: runtime health endpoint & tenant-scoped Supabase Storage file endpoints.
"""

from pathlib import Path

import django
from django.conf import settings
from django.http import FileResponse, Http404, HttpRequest, HttpResponse
from django.views.static import serve as serve_static_file
from django.db import transaction
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


FRONTEND_DIST_DIR = Path(settings.BASE_DIR).parent / 'frontend' / 'dist'


def frontend_app(request: HttpRequest) -> HttpResponse:
    """Serve the built Vite SPA for same-origin local development."""
    index_file = FRONTEND_DIST_DIR / 'index.html'
    if not index_file.is_file():
        return HttpResponse(
            'Frontend build not found. Run `npm run build` from the frontend directory.',
            status=503,
            content_type='text/plain; charset=utf-8',
        )
    return FileResponse(index_file.open('rb'), content_type='text/html; charset=utf-8')


def frontend_asset(request: HttpRequest, path: str) -> HttpResponse:
    """Serve Vite build assets; Django static serving is for local development only."""
    if not settings.DEBUG:
        raise Http404
    return serve_static_file(request, path, document_root=str(FRONTEND_DIST_DIR / 'assets'))

from shared.exceptions import AppBaseException
from shared.permissions import HasActiveTenantMembership
from shared.storage.service import SupabaseStorageService

from .models import StoredFile
from .serializers import (
    SignedUploadRequestSerializer,
    StoredFileSerializer,
    UploadFileSerializer,
)
from .services import (
    assert_file_permission,
    create_signed_upload_record,
    resolve_accessible_file_url,
    upload_tenant_file_record,
)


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
        operation_id='health_retrieve',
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


def _get_tenant_file_or_404(tenant, file_id) -> StoredFile:
    stored = (
        StoredFile.objects.filter(id=file_id, tenant=tenant)
        .exclude(upload_status=StoredFile.UploadStatus.DELETED)
        .first()
    )
    if stored is None:
        raise AppBaseException('Stored file not found.', code='FILE_NOT_FOUND', status_code=404)
    return stored


class TenantFileUploadView(APIView):
    permission_classes = [HasActiveTenantMembership]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(
        tags=['Files'],
        operation_id='tenants_files_upload',
        request=UploadFileSerializer,
        responses={201: StoredFileSerializer},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = UploadFileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        assert_file_permission(
            membership=request.membership,
            tenant_permissions=request.tenant_permissions,
            category=data['category'],
            write=True,
        )

        stored, access_url = upload_tenant_file_record(
            tenant=request.tenant,
            user=request.user,
            category=data['category'],
            file_obj=data['file'],
            visibility=data.get('visibility'),
            associated_model=data.get('associated_model', ''),
            associated_object_id=data.get('associated_object_id', ''),
        )
        return Response(
            StoredFileSerializer(stored, context={'access_url': access_url}).data,
            status=status.HTTP_201_CREATED,
        )


class TenantFileSignedUploadView(APIView):
    permission_classes = [HasActiveTenantMembership]

    @extend_schema(
        tags=['Files'],
        operation_id='tenants_files_signed_upload',
        request=SignedUploadRequestSerializer,
        responses={
            201: inline_serializer(
                'SignedUploadResponse',
                fields={
                    'file_id': drf_serializers.UUIDField(),
                    'bucket': drf_serializers.CharField(),
                    'path': drf_serializers.CharField(),
                    'signed_url': drf_serializers.CharField(),
                    'token': drf_serializers.CharField(),
                },
            )
        },
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = SignedUploadRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        assert_file_permission(
            membership=request.membership,
            tenant_permissions=request.tenant_permissions,
            category=data['category'],
            write=True,
        )

        stored, auth_upload = create_signed_upload_record(
            tenant=request.tenant,
            user=request.user,
            category=data['category'],
            filename=data['filename'],
            content_type=data['content_type'],
            file_size=data['file_size'],
            visibility=data.get('visibility'),
            associated_model=data.get('associated_model', ''),
            associated_object_id=data.get('associated_object_id', ''),
        )
        return Response(
            {
                'file_id': stored.id,
                'bucket': auth_upload.bucket,
                'path': auth_upload.path,
                'signed_url': auth_upload.signed_url,
                'token': auth_upload.token,
            },
            status=status.HTTP_201_CREATED,
        )


class TenantFileVerifyView(APIView):
    permission_classes = [HasActiveTenantMembership]

    @extend_schema(
        tags=['Files'],
        operation_id='tenants_files_verify',
        request=None,
        responses={200: StoredFileSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, file_id: str) -> Response:
        stored = _get_tenant_file_or_404(request.tenant, file_id)
        assert_file_permission(
            membership=request.membership,
            tenant_permissions=request.tenant_permissions,
            category=stored.category,
            write=True,
        )

        svc = SupabaseStorageService()
        svc.verify_direct_upload(
            tenant_id=str(request.tenant.id),
            bucket=stored.storage_bucket,
            path=stored.storage_path,
            category=stored.category,
        )
        stored.upload_status = StoredFile.UploadStatus.VERIFIED
        stored.save(update_fields=['upload_status', 'updated_at'])
        access_url = resolve_accessible_file_url(stored, svc)
        return Response(
            StoredFileSerializer(stored, context={'access_url': access_url}).data,
            status=status.HTTP_200_OK,
        )


class TenantFileDownloadUrlView(APIView):
    permission_classes = [HasActiveTenantMembership]

    @extend_schema(
        tags=['Files'],
        operation_id='tenants_files_download_url',
        responses={
            200: inline_serializer(
                'FileDownloadUrlResponse',
                fields={
                    'file_id': drf_serializers.UUIDField(),
                    'url': drf_serializers.CharField(),
                    'expires_in': drf_serializers.IntegerField(),
                    'visibility': drf_serializers.CharField(),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str, file_id: str) -> Response:
        stored = _get_tenant_file_or_404(request.tenant, file_id)
        assert_file_permission(
            membership=request.membership,
            tenant_permissions=request.tenant_permissions,
            category=stored.category,
            write=False,
        )
        url = resolve_accessible_file_url(stored)
        return Response(
            {
                'file_id': stored.id,
                'url': url,
                'expires_in': int(getattr(settings, 'SUPABASE_SIGNED_URL_EXPIRES_SECONDS', 300)),
                'visibility': stored.visibility,
            },
            status=status.HTTP_200_OK,
        )


class TenantFileDetailView(APIView):
    permission_classes = [HasActiveTenantMembership]

    @extend_schema(
        tags=['Files'],
        operation_id='tenants_files_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'FileDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, file_id: str) -> Response:
        stored = _get_tenant_file_or_404(request.tenant, file_id)
        assert_file_permission(
            membership=request.membership,
            tenant_permissions=request.tenant_permissions,
            category=stored.category,
            write=True,
        )
        SupabaseStorageService().delete_file(
            tenant_id=str(request.tenant.id),
            bucket=stored.storage_bucket,
            path=stored.storage_path,
        )
        stored.upload_status = StoredFile.UploadStatus.DELETED
        stored.save(update_fields=['upload_status', 'updated_at'])
        return Response({'success': True}, status=status.HTTP_200_OK)
