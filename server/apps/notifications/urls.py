from django.urls import path

from .views import TenantNotificationListView, TenantNotificationReadView

urlpatterns = [
    path(
        'tenants/<uuid:tenant_id>/notifications/',
        TenantNotificationListView.as_view(),
        name='tenant-notification-list',
    ),
    path(
        'tenants/<uuid:tenant_id>/notifications/<uuid:notification_id>/read/',
        TenantNotificationReadView.as_view(),
        name='tenant-notification-read',
    ),
]
