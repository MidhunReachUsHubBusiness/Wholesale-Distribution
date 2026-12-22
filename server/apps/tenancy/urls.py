from django.urls import path

from .views import (
    BranchDetailView,
    BranchListCreateView,
    EmployeeDetailView,
    EmployeeListView,
    EmployeeStatusView,
    InvitationAcceptView,
    InvitationLookupView,
    InvitationRejectView,
    TenantDetailView,
    TenantInvitationListCreateView,
    TenantInvitationResendView,
    TenantInvitationRevokeView,
    TenantListCreateView,
)

urlpatterns = [
    path('tenants/', TenantListCreateView.as_view(), name='tenant-list-create'),
    path('tenants/<uuid:tenant_id>/', TenantDetailView.as_view(), name='tenant-detail'),
    path('tenants/<uuid:tenant_id>/branches/', BranchListCreateView.as_view(), name='tenant-branch-list-create'),
    path(
        'tenants/<uuid:tenant_id>/branches/<uuid:branch_id>/',
        BranchDetailView.as_view(),
        name='tenant-branch-detail',
    ),
    path('tenants/<uuid:tenant_id>/employees/', EmployeeListView.as_view(), name='tenant-employee-list'),
    path(
        'tenants/<uuid:tenant_id>/employees/<uuid:employee_id>/',
        EmployeeDetailView.as_view(),
        name='tenant-employee-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/employees/<uuid:employee_id>/status/',
        EmployeeStatusView.as_view(),
        name='tenant-employee-status',
    ),
    path(
        'tenants/<uuid:tenant_id>/invitations/',
        TenantInvitationListCreateView.as_view(),
        name='tenant-invitation-list-create',
    ),
    path(
        'tenants/<uuid:tenant_id>/invitations/<uuid:invitation_id>/revoke/',
        TenantInvitationRevokeView.as_view(),
        name='tenant-invitation-revoke',
    ),
    path(
        'tenants/<uuid:tenant_id>/invitations/<uuid:invitation_id>/resend/',
        TenantInvitationResendView.as_view(),
        name='tenant-invitation-resend',
    ),
    path('invitations/lookup/<str:code>/', InvitationLookupView.as_view(), name='invitation-lookup'),
    path('invitations/<str:code>/accept/', InvitationAcceptView.as_view(), name='invitation-accept'),
    path('invitations/<str:code>/reject/', InvitationRejectView.as_view(), name='invitation-reject'),
]
