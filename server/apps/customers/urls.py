from django.urls import path

from .views import (
    CustomerDetailView,
    CustomerGroupDetailView,
    CustomerGroupListCreateView,
    CustomerListCreateView,
)

urlpatterns = [
    path(
        'tenants/<uuid:tenant_id>/customer-groups/',
        CustomerGroupListCreateView.as_view(),
        name='tenant-customer-group-list-create',
    ),
    path(
        'tenants/<uuid:tenant_id>/customer-groups/<uuid:group_id>/',
        CustomerGroupDetailView.as_view(),
        name='tenant-customer-group-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/customers/',
        CustomerListCreateView.as_view(),
        name='tenant-customer-list-create',
    ),
    path(
        'tenants/<uuid:tenant_id>/customers/<uuid:customer_id>/',
        CustomerDetailView.as_view(),
        name='tenant-customer-detail',
    ),
]
