from django.urls import path

from .views import (
    CommunicationHistoryView,
    CommunicationProviderDetailView,
    CommunicationProviderListView,
    CustomerFollowUpActionView,
    CustomerFollowUpListView,
    RecipientConsentView,
    SendCommunicationView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/communications/history/', CommunicationHistoryView.as_view(), name='tenant-communications-history'),
    path('tenants/<uuid:tenant_id>/communications/send/', SendCommunicationView.as_view(), name='tenant-communications-send'),
    path('tenants/<uuid:tenant_id>/communications/providers/', CommunicationProviderListView.as_view(), name='tenant-communications-providers'),
    path(
        'tenants/<uuid:tenant_id>/communications/providers/<str:channel>/',
        CommunicationProviderDetailView.as_view(),
        name='tenant-communications-provider-detail',
    ),
    path('tenants/<uuid:tenant_id>/communications/consents/', RecipientConsentView.as_view(), name='tenant-communications-consents'),
    path('tenants/<uuid:tenant_id>/communications/follow-ups/', CustomerFollowUpListView.as_view(), name='tenant-communications-followups'),
    path(
        'tenants/<uuid:tenant_id>/communications/follow-ups/<uuid:task_id>/<str:action>/',
        CustomerFollowUpActionView.as_view(),
        name='tenant-communications-followup-action',
    ),
]
