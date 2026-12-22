from django.urls import path

from .views import (
    PlatformBusinessDetailView,
    PlatformBusinessListView,
    PlatformBusinessStatusView,
    PlatformIntegrationDetailView,
    PlatformIntegrationListView,
    PlatformMetricsView,
    PlatformSettingsView,
    PlatformSubscriptionLegacyListView,
    PlatformSubscriptionPlanDetailView,
    PlatformSubscriptionPlanListView,
    PlatformTenantSubscriptionDetailView,
    PlatformTenantSubscriptionListView,
    PlatformUsageMonitoringView,
    PlatformUserListView,
)

urlpatterns = [
    path('platform/metrics/', PlatformMetricsView.as_view(), name='platform-metrics'),
    path('platform/usage/', PlatformUsageMonitoringView.as_view(), name='platform-usage'),
    path('platform/businesses/', PlatformBusinessListView.as_view(), name='platform-businesses'),
    path(
        'platform/businesses/<uuid:tenant_id>/',
        PlatformBusinessDetailView.as_view(),
        name='platform-business-detail',
    ),
    path(
        'platform/businesses/<uuid:tenant_id>/status/',
        PlatformBusinessStatusView.as_view(),
        name='platform-business-status',
    ),
    path('platform/users/', PlatformUserListView.as_view(), name='platform-users'),
    path('platform/subscriptions/', PlatformSubscriptionLegacyListView.as_view(), name='platform-subscriptions'),
    path('platform/plans/', PlatformSubscriptionPlanListView.as_view(), name='platform-plans'),
    path('platform/plans/<str:plan_id>/', PlatformSubscriptionPlanDetailView.as_view(), name='platform-plan-detail'),
    path(
        'platform/subscriptions/tenants/',
        PlatformTenantSubscriptionListView.as_view(),
        name='platform-tenant-subscriptions',
    ),
    path(
        'platform/subscriptions/tenants/<uuid:tenant_id>/',
        PlatformTenantSubscriptionDetailView.as_view(),
        name='platform-tenant-subscription-detail',
    ),
    path('platform/integrations/', PlatformIntegrationListView.as_view(), name='platform-integrations'),
    path('platform/integrations/<str:key>/', PlatformIntegrationDetailView.as_view(), name='platform-integration-detail'),
    path('platform/settings/', PlatformSettingsView.as_view(), name='platform-settings'),
]
