from django.urls import path

from .views import (
    BatchListCreateView,
    InventoryOverviewView,
    LowStockRequisitionView,
    LowStockView,
    ProductInventoryView,
    StockAdjustmentCreateView,
    StockMovementListView,
    StockTransferListCreateView,
    StockTransferStatusView,
    WarehouseInventoryView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/inventory/', InventoryOverviewView.as_view(), name='tenant-inventory-overview'),
    path(
        'tenants/<uuid:tenant_id>/inventory/products/<uuid:product_id>/',
        ProductInventoryView.as_view(),
        name='tenant-inventory-product',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/warehouses/<uuid:warehouse_id>/',
        WarehouseInventoryView.as_view(),
        name='tenant-inventory-warehouse',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/movements/',
        StockMovementListView.as_view(),
        name='tenant-inventory-movements',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/adjustments/',
        StockAdjustmentCreateView.as_view(),
        name='tenant-inventory-adjustments',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/transfers/',
        StockTransferListCreateView.as_view(),
        name='tenant-inventory-transfers',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/transfers/<uuid:transfer_id>/status/',
        StockTransferStatusView.as_view(),
        name='tenant-inventory-transfer-status',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/low-stock/',
        LowStockView.as_view(),
        name='tenant-inventory-low-stock',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/requisitions/',
        LowStockRequisitionView.as_view(),
        name='tenant-inventory-requisitions',
    ),
    path(
        'tenants/<uuid:tenant_id>/inventory/batches/',
        BatchListCreateView.as_view(),
        name='tenant-inventory-batches',
    ),
]
