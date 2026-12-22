from django.urls import path

from .views import (
    BrandDetailView,
    BrandListCreateView,
    CategoryDetailView,
    CategoryListCreateView,
    ProductActivityView,
    ProductBulkStatusView,
    ProductDetailView,
    ProductListCreateView,
    ProductSuppliersView,
    UnitDetailView,
    UnitListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/products/', ProductListCreateView.as_view(), name='tenant-product-list-create'),
    path(
        'tenants/<uuid:tenant_id>/products/bulk-status/',
        ProductBulkStatusView.as_view(),
        name='tenant-product-bulk-status',
    ),
    path(
        'tenants/<uuid:tenant_id>/products/<uuid:product_id>/',
        ProductDetailView.as_view(),
        name='tenant-product-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/products/<uuid:product_id>/suppliers/',
        ProductSuppliersView.as_view(),
        name='tenant-product-suppliers',
    ),
    path(
        'tenants/<uuid:tenant_id>/products/<uuid:product_id>/activity/',
        ProductActivityView.as_view(),
        name='tenant-product-activity',
    ),
    path('tenants/<uuid:tenant_id>/categories/', CategoryListCreateView.as_view(), name='tenant-category-list-create'),
    path(
        'tenants/<uuid:tenant_id>/categories/<uuid:category_id>/',
        CategoryDetailView.as_view(),
        name='tenant-category-detail',
    ),
    path('tenants/<uuid:tenant_id>/brands/', BrandListCreateView.as_view(), name='tenant-brand-list-create'),
    path(
        'tenants/<uuid:tenant_id>/brands/<uuid:brand_id>/',
        BrandDetailView.as_view(),
        name='tenant-brand-detail',
    ),
    path('tenants/<uuid:tenant_id>/units/', UnitListCreateView.as_view(), name='tenant-unit-list-create'),
    path(
        'tenants/<uuid:tenant_id>/units/<uuid:unit_id>/',
        UnitDetailView.as_view(),
        name='tenant-unit-detail',
    ),
]
