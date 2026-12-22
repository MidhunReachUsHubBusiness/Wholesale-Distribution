from django.urls import path

from .views import (
    SupplierDetailView,
    SupplierListCreateView,
    SupplierProductDeleteView,
    SupplierProductListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/suppliers/', SupplierListCreateView.as_view(), name='tenant-supplier-list-create'),
    path(
        'tenants/<uuid:tenant_id>/suppliers/<uuid:supplier_id>/',
        SupplierDetailView.as_view(),
        name='tenant-supplier-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/suppliers/<uuid:supplier_id>/products/',
        SupplierProductListCreateView.as_view(),
        name='tenant-supplier-products-list-create',
    ),
    path(
        'tenants/<uuid:tenant_id>/suppliers/<uuid:supplier_id>/products/<uuid:link_id>/',
        SupplierProductDeleteView.as_view(),
        name='tenant-supplier-product-delete',
    ),
]
