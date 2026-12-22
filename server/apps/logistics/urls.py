from django.urls import path

from .views import (
    DeliveryRouteActionView,
    DeliveryRouteListCreateView,
    DeliveryStaffListView,
    DeliveryTaskAssignView,
    DeliveryTaskCompleteView,
    DeliveryTaskDetailView,
    DeliveryTaskListCreateView,
    DeliveryTaskStatusView,
    ShipmentTrackingView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/logistics/deliveries/', DeliveryTaskListCreateView.as_view(), name='tenant-logistics-deliveries'),
    path(
        'tenants/<uuid:tenant_id>/logistics/deliveries/<uuid:delivery_id>/',
        DeliveryTaskDetailView.as_view(),
        name='tenant-logistics-delivery-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/logistics/deliveries/<uuid:delivery_id>/assign/',
        DeliveryTaskAssignView.as_view(),
        name='tenant-logistics-delivery-assign',
    ),
    path(
        'tenants/<uuid:tenant_id>/logistics/deliveries/<uuid:delivery_id>/status/',
        DeliveryTaskStatusView.as_view(),
        name='tenant-logistics-delivery-status',
    ),
    path(
        'tenants/<uuid:tenant_id>/logistics/deliveries/<uuid:delivery_id>/complete/',
        DeliveryTaskCompleteView.as_view(),
        name='tenant-logistics-delivery-complete',
    ),
    path('tenants/<uuid:tenant_id>/logistics/routes/', DeliveryRouteListCreateView.as_view(), name='tenant-logistics-routes'),
    path(
        'tenants/<uuid:tenant_id>/logistics/routes/<uuid:route_id>/<str:action>/',
        DeliveryRouteActionView.as_view(),
        name='tenant-logistics-route-action',
    ),
    path('tenants/<uuid:tenant_id>/logistics/drivers/', DeliveryStaffListView.as_view(), name='tenant-logistics-drivers'),
    path('tenants/<uuid:tenant_id>/logistics/tracking/<str:tracking_ref>/', ShipmentTrackingView.as_view(), name='tenant-logistics-tracking'),
]
