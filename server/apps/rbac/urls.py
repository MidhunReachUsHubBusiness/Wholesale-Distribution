from django.urls import path

from .views import (
    PermissionCatalogView,
    RoleDetailView,
    RoleDuplicateView,
    RoleListCreateView,
    RolePermissionsUpdateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/roles/', RoleListCreateView.as_view(), name='rbac-role-list-create'),
    path('tenants/<uuid:tenant_id>/roles/<uuid:role_id>/', RoleDetailView.as_view(), name='rbac-role-detail'),
    path(
        'tenants/<uuid:tenant_id>/roles/<uuid:role_id>/duplicate/',
        RoleDuplicateView.as_view(),
        name='rbac-role-duplicate',
    ),
    path(
        'tenants/<uuid:tenant_id>/roles/<uuid:role_id>/permissions/',
        RolePermissionsUpdateView.as_view(),
        name='rbac-role-permissions',
    ),
    path(
        'tenants/<uuid:tenant_id>/permissions/',
        PermissionCatalogView.as_view(),
        name='rbac-permission-catalog',
    ),
]
