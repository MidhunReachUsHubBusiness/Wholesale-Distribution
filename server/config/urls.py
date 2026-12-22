"""
Root URL configuration for the Wholesale & Distribution SaaS backend.

Note: Local `media/` URL serving is intentionally omitted; all business objects
are stored privately in Supabase Storage and accessed via signed URLs.
"""

from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.core.views import HealthCheckView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/health/', HealthCheckView.as_view(), name='api-health'),
    path('api/v1/schema/', SpectacularAPIView.as_view(), name='api-schema'),
    path(
        'api/v1/docs/',
        SpectacularSwaggerView.as_view(url_name='api-schema'),
        name='api-docs',
    ),
    path(
        'api/v1/redoc/',
        SpectacularRedocView.as_view(url_name='api-schema'),
        name='api-redoc',
    ),
    path('api/v1/auth/', include('apps.accounts.urls')),
    path('api/v1/', include('apps.tenancy.urls')),
    path('api/v1/', include('apps.rbac.urls')),
]
