"""
Root URL configuration for the Wholesale & Distribution SaaS backend.

Note: Local `media/` URL serving is intentionally omitted; all business objects
are stored privately in Supabase Storage and accessed via signed URLs.
"""

from django.contrib import admin
from django.conf import settings
from django.urls import include, path, re_path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.core.views import HealthCheckView, frontend_app, frontend_asset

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
    path('api/v1/', include('apps.core.urls')),
    path('api/v1/', include('apps.tenancy.urls')),
    path('api/v1/', include('apps.rbac.urls')),
    path('api/v1/', include('apps.notifications.urls')),
    path('api/v1/', include('apps.subscriptions.urls')),
    path('api/v1/', include('apps.audit.urls')),
    path('api/v1/', include('apps.warehouses.urls')),
    path('api/v1/', include('apps.suppliers.urls')),
    path('api/v1/', include('apps.catalog.urls')),
    path('api/v1/', include('apps.customers.urls')),
    path('api/v1/', include('apps.inventory.urls')),
    path('api/v1/', include('apps.purchasing.urls')),
    path('api/v1/', include('apps.sales.urls')),
    path('api/v1/', include('apps.returns.urls')),
    path('api/v1/', include('apps.finance.urls')),
    path('api/v1/', include('apps.logistics.urls')),
    path('api/v1/', include('apps.communications.urls')),
    path('api/v1/', include('apps.automation.urls')),
    path('api/v1/', include('apps.analytics.urls')),
]

# Local single-origin mode: Django serves the Vite build at / and handles SPA
# deep links. API/admin/static routes above retain precedence. In production on
# Vercel, vercel.json routes the frontend build to its static service instead.
if settings.DEBUG:
    urlpatterns += [
        re_path(r'^assets/(?P<path>.+)$', frontend_asset, name='frontend-asset'),
        re_path(r'^(?!api/|admin/|static/|assets/).*$' , frontend_app, name='frontend-app'),
    ]
