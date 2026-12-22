from django.urls import path

from .views import PlatformAuditLogListView

urlpatterns = [
    path('platform/audit-logs/', PlatformAuditLogListView.as_view(), name='platform-audit-logs'),
]
