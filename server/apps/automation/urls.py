from django.urls import path

from .views import (
    AutomationExecutionActionView,
    AutomationExecutionListView,
    AutomationRuleActionView,
    AutomationRuleDetailView,
    AutomationRuleListCreateView,
    DomainEventListView,
    RunScheduledAutomationView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/automation/rules/', AutomationRuleListCreateView.as_view(), name='tenant-automation-rules'),
    path(
        'tenants/<uuid:tenant_id>/automation/rules/<uuid:rule_id>/',
        AutomationRuleDetailView.as_view(),
        name='tenant-automation-rule-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/automation/rules/<uuid:rule_id>/<str:action>/',
        AutomationRuleActionView.as_view(),
        name='tenant-automation-rule-action',
    ),
    path('tenants/<uuid:tenant_id>/automation/executions/', AutomationExecutionListView.as_view(), name='tenant-automation-executions'),
    path(
        'tenants/<uuid:tenant_id>/automation/executions/<uuid:execution_id>/<str:action>/',
        AutomationExecutionActionView.as_view(),
        name='tenant-automation-execution-action',
    ),
    path('tenants/<uuid:tenant_id>/automation/events/', DomainEventListView.as_view(), name='tenant-automation-events'),
    path('tenants/<uuid:tenant_id>/automation/schedules/run/', RunScheduledAutomationView.as_view(), name='tenant-automation-schedules-run'),
]
