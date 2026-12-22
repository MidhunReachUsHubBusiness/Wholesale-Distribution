from django.urls import path

from .views import (
    TenantFileDetailView,
    TenantFileDownloadUrlView,
    TenantFileSignedUploadView,
    TenantFileUploadView,
    TenantFileVerifyView,
)

urlpatterns = [
    path(
        'tenants/<uuid:tenant_id>/files/upload/',
        TenantFileUploadView.as_view(),
        name='tenant-file-upload',
    ),
    path(
        'tenants/<uuid:tenant_id>/files/signed-upload/',
        TenantFileSignedUploadView.as_view(),
        name='tenant-file-signed-upload',
    ),
    path(
        'tenants/<uuid:tenant_id>/files/<uuid:file_id>/verify/',
        TenantFileVerifyView.as_view(),
        name='tenant-file-verify',
    ),
    path(
        'tenants/<uuid:tenant_id>/files/<uuid:file_id>/download-url/',
        TenantFileDownloadUrlView.as_view(),
        name='tenant-file-download-url',
    ),
    path(
        'tenants/<uuid:tenant_id>/files/<uuid:file_id>/',
        TenantFileDetailView.as_view(),
        name='tenant-file-detail',
    ),
]
