from django.urls import path

from .views import (
    StorageLocationDetailView,
    StorageLocationListCreateView,
    WarehouseDetailView,
    WarehouseListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/warehouses/', WarehouseListCreateView.as_view(), name='tenant-warehouse-list-create'),
    path(
        'tenants/<uuid:tenant_id>/warehouses/<uuid:warehouse_id>/',
        WarehouseDetailView.as_view(),
        name='tenant-warehouse-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/storage-locations/',
        StorageLocationListCreateView.as_view(),
        name='tenant-storage-location-list-create',
    ),
    path(
        'tenants/<uuid:tenant_id>/storage-locations/<uuid:location_id>/',
        StorageLocationDetailView.as_view(),
        name='tenant-storage-location-detail',
    ),
]
