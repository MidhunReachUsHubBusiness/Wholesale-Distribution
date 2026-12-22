from django.urls import path

from .views import (
    BusinessInsightsView,
    CustomReportCatalogView,
    DemandForecastingView,
    ExecutiveAnalyticsView,
    ExportCustomReportView,
    ExportHistoryView,
    OperationsAnalyticsView,
    RunCustomReportView,
    ScheduledReportActionView,
    ScheduledReportListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/analytics/executive/', ExecutiveAnalyticsView.as_view(), name='tenant-analytics-executive'),
    path('tenants/<uuid:tenant_id>/analytics/operations/', OperationsAnalyticsView.as_view(), name='tenant-analytics-operations'),
    path('tenants/<uuid:tenant_id>/analytics/forecasting/', DemandForecastingView.as_view(), name='tenant-analytics-forecasting'),
    path('tenants/<uuid:tenant_id>/analytics/reports/catalog/', CustomReportCatalogView.as_view(), name='tenant-analytics-reports-catalog'),
    path('tenants/<uuid:tenant_id>/analytics/reports/run/', RunCustomReportView.as_view(), name='tenant-analytics-reports-run'),
    path('tenants/<uuid:tenant_id>/analytics/reports/export/', ExportCustomReportView.as_view(), name='tenant-analytics-reports-export'),
    path('tenants/<uuid:tenant_id>/analytics/exports/', ExportHistoryView.as_view(), name='tenant-analytics-exports'),
    path('tenants/<uuid:tenant_id>/analytics/scheduled-reports/', ScheduledReportListCreateView.as_view(), name='tenant-analytics-scheduled-reports'),
    path(
        'tenants/<uuid:tenant_id>/analytics/scheduled-reports/<uuid:schedule_id>/<str:action>/',
        ScheduledReportActionView.as_view(),
        name='tenant-analytics-scheduled-report-action',
    ),
    path('tenants/<uuid:tenant_id>/analytics/insights/', BusinessInsightsView.as_view(), name='tenant-analytics-insights'),
]
