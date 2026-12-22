from django.db import transaction
from django.db.models import Q
from django.db import transaction
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.rbac.models import Role
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import Branch, BusinessInvitation, BusinessMembership, Tenant
from .serializers import (
    BranchSerializer,
    BranchWriteSerializer,
    BusinessSettingsSerializer,
    CreateInvitationSerializer,
    CreateTenantSerializer,
    EmployeeSerializer,
    EmployeeStatusSerializer,
    InvitationSerializer,
    TenantSerializer,
    UpdateEmployeeSerializer,
    UpdateSettingsAddressSerializer,
    UpdateSettingsGeneralSerializer,
    UpdateSettingsNotificationsSerializer,
    UpdateSettingsRegionalSerializer,
    UpdateSettingsTaxSerializer,
    UpdateTenantSerializer,
    UserBusinessMembershipSerializer,
    build_business_settings_payload,
)
from .services import (
    accept_business_invitation,
    create_invitation_for_tenant,
    create_tenant_with_defaults,
    get_or_create_notification_preferences,
    resend_invitation_for_tenant,
)


class TenantListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Tenants'],
        operation_id='tenants_list',
        responses={200: UserBusinessMembershipSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        memberships = (
            BusinessMembership.objects.select_related('tenant', 'role')
            .prefetch_related('role__role_permissions__permission')
            .filter(user=request.user, status=BusinessMembership.Status.ACTIVE)
        )
        return Response(
            UserBusinessMembershipSerializer(memberships, many=True).data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=['Tenants'],
        operation_id='tenants_create',
        request=CreateTenantSerializer,
        responses={
            201: inline_serializer(
                'CreateTenantResponse',
                fields={
                    'tenant': TenantSerializer(),
                    'membership': UserBusinessMembershipSerializer(),
                },
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = CreateTenantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        tenant, _, membership = create_tenant_with_defaults(
            owner_user=request.user,
            data=serializer.validated_data,
        )
        return Response(
            {
                'tenant': TenantSerializer(tenant).data,
                'membership': UserBusinessMembershipSerializer(membership).data,
            },
            status=status.HTTP_201_CREATED,
        )


class TenantDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('business.view',),
        'PATCH': ('business.update',),
    }

    @extend_schema(
        tags=['Tenants'],
        operation_id='tenants_retrieve',
        responses={200: TenantSerializer},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(TenantSerializer(request.tenant).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Tenants'],
        operation_id='tenants_partial_update',
        request=UpdateTenantSerializer,
        responses={200: TenantSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        tenant: Tenant = request.tenant
        serializer = UpdateTenantSerializer(instance=tenant, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        for field, value in serializer.validated_data.items():
            if isinstance(value, str):
                value = value.strip()
            setattr(tenant, field, value)

        tenant.save()
        return Response(TenantSerializer(tenant).data, status=status.HTTP_200_OK)


class BranchListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('branches.view',),
        'POST': ('branches.create',),
    }

    @extend_schema(
        tags=['Branches'],
        operation_id='tenants_branches_list',
        responses={200: BranchSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        branches = Branch.objects.filter(tenant=request.tenant)
        return Response(BranchSerializer(branches, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Branches'],
        operation_id='tenants_branches_create',
        request=BranchWriteSerializer,
        responses={201: BranchSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = BranchWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if Branch.objects.filter(tenant=request.tenant, code__iexact=data['code'].strip()).exists():
            raise AppBaseException(
                'A branch with this code already exists in this business.',
                code='BRANCH_CODE_EXISTS',
                status_code=409,
            )

        if data.get('is_primary'):
            Branch.objects.filter(tenant=request.tenant, is_primary=True).update(is_primary=False)

        branch = Branch.objects.create(
            tenant=request.tenant,
            name=data['name'].strip(),
            code=data['code'].strip().upper(),
            type=data['type'],
            email=data.get('email', ''),
            phone=data.get('phone', ''),
            manager_name=data.get('manager_name', ''),
            address_line1=data['address_line1'].strip(),
            city=data['city'].strip(),
            state=data['state'].strip(),
            country=data['country'].strip(),
            postal_code=data['postal_code'].strip(),
            is_primary=bool(data.get('is_primary', False)),
            status=data.get('status', Branch.Status.ACTIVE),
        )
        return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)


class BranchDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('branches.view',),
        'PATCH': ('branches.update', 'branches.manage'),
        'DELETE': ('branches.delete',),
    }

    def _get_branch(self, tenant: Tenant, branch_id: str) -> Branch:
        branch = Branch.objects.filter(id=branch_id, tenant=tenant).first()
        if branch is None:
            raise AppBaseException('Branch not found.', code='BRANCH_NOT_FOUND', status_code=404)
        return branch

    @extend_schema(
        tags=['Branches'],
        operation_id='tenants_branches_retrieve',
        responses={200: BranchSerializer},
    )
    def get(self, request: Request, tenant_id: str, branch_id: str) -> Response:
        branch = self._get_branch(request.tenant, branch_id)
        return Response(BranchSerializer(branch).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Branches'],
        operation_id='tenants_branches_partial_update',
        request=BranchWriteSerializer,
        responses={200: BranchSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, branch_id: str) -> Response:
        branch = self._get_branch(request.tenant, branch_id)
        serializer = BranchWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if data.get('is_primary') is True:
            Branch.objects.filter(tenant=request.tenant, is_primary=True).exclude(id=branch.id).update(
                is_primary=False
            )
        elif data.get('is_primary') is False and branch.is_primary:
            raise AppBaseException(
                'Cannot unset primary branch directly; mark another branch as primary first.',
                code='PRIMARY_BRANCH_REQUIRED',
                status_code=400,
            )

        for field, value in data.items():
            setattr(branch, field, value)
        branch.save()
        return Response(BranchSerializer(branch).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Branches'],
        operation_id='tenants_branches_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'BranchDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    def delete(self, request: Request, tenant_id: str, branch_id: str) -> Response:
        branch = self._get_branch(request.tenant, branch_id)
        if branch.is_primary:
            raise AppBaseException(
                'The primary Head Office branch cannot be deleted.',
                code='PRIMARY_BRANCH_PROTECTED',
                status_code=400,
            )
        branch.delete()
        return Response({'success': True}, status=status.HTTP_200_OK)


class EmployeeListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('employees.view',)

    @extend_schema(
        tags=['Employees'],
        operation_id='tenants_employees_list',
        responses={
            200: inline_serializer(
                'PaginatedEmployeeResponse',
                fields={
                    'items': EmployeeSerializer(many=True),
                    'total': drf_serializers.IntegerField(),
                    'page': drf_serializers.IntegerField(),
                    'page_size': drf_serializers.IntegerField(),
                    'total_pages': drf_serializers.IntegerField(),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            BusinessMembership.objects.select_related('user', 'role', 'branch')
            .filter(tenant=request.tenant)
        )
        search = (request.query_params.get('search') or '').strip()
        role_id = (request.query_params.get('role_id') or request.query_params.get('roleId') or '').strip()
        department = (request.query_params.get('department') or '').strip()
        emp_status = (request.query_params.get('status') or '').strip()

        if search:
            qs = qs.filter(
                Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(user__phone__icontains=search)
            )
        if role_id and role_id != 'all':
            qs = qs.filter(role_id=role_id)
        if department and department != 'all':
            qs = qs.filter(department__iexact=department)
        if emp_status and emp_status != 'all':
            qs = qs.filter(status=emp_status)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = EmployeeSerializer(page, many=True).data
        return paginator.get_paginated_response(data)


class EmployeeDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('employees.view',),
        'PATCH': ('employees.update',),
    }

    def _get_emp(self, tenant: Tenant, employee_id: str) -> BusinessMembership:
        emp = (
            BusinessMembership.objects.select_related('user', 'role', 'branch')
            .filter(id=employee_id, tenant=tenant)
            .first()
        )
        if emp is None:
            raise AppBaseException('Employee not found.', code='EMPLOYEE_NOT_FOUND', status_code=404)
        return emp

    @extend_schema(
        tags=['Employees'],
        operation_id='tenants_employees_retrieve',
        responses={200: EmployeeSerializer},
    )
    def get(self, request: Request, tenant_id: str, employee_id: str) -> Response:
        emp = self._get_emp(request.tenant, employee_id)
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Employees'],
        operation_id='tenants_employees_partial_update',
        request=UpdateEmployeeSerializer,
        responses={200: EmployeeSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, employee_id: str) -> Response:
        emp = self._get_emp(request.tenant, employee_id)
        serializer = UpdateEmployeeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # Guard against non-owners modifying the Business Owner or Platform Admin identity fields.
        if emp.is_owner and not request.membership.is_owner and emp.user_id != request.user.id:
            raise AppBaseException(
                'Only the Business Owner may modify owner employee attributes.',
                code='OWNER_PROFILE_PROTECTED',
                status_code=403,
            )

        wants_user_update = any(k in data for k in ('first_name', 'last_name', 'phone'))
        if wants_user_update:
            if emp.user.is_platform_admin and emp.user_id != request.user.id:
                raise AppBaseException(
                    'Platform administrator account fields cannot be altered via workspace employee edit.',
                    code='PROTECTED_USER_PROFILE',
                    status_code=403,
                )
            user_fields = []
            if 'first_name' in data:
                emp.user.first_name = data['first_name'].strip()
                user_fields.append('first_name')
            if 'last_name' in data:
                emp.user.last_name = data['last_name'].strip()
                user_fields.append('last_name')
            if 'phone' in data:
                emp.user.phone = data['phone'].strip()
                user_fields.append('phone')
            if user_fields:
                emp.user.save(update_fields=[*user_fields, 'updated_at'])

        if 'role_id' in data:
            role = Role.objects.filter(id=data['role_id'], tenant=request.tenant, is_active=True).first()
            if role is None:
                raise AppBaseException('Valid active tenant role is required.', code='INVALID_ROLE', status_code=400)
            if emp.is_owner and not role.is_owner_role:
                raise AppBaseException(
                    'Primary Business Owner cannot be demoted from the owner role.',
                    code='SOLE_OWNER_PROTECTED',
                    status_code=400,
                )
            emp.role = role

        if 'department' in data:
            emp.department = data['department'].strip()

        if 'branch_id' in data:
            if data['branch_id'] is None:
                emp.branch = None
            else:
                branch = Branch.objects.filter(id=data['branch_id'], tenant=request.tenant).first()
                if branch is None:
                    raise AppBaseException('Branch does not belong to this tenant.', code='INVALID_BRANCH', status_code=400)
                emp.branch = branch
        elif data.get('branch_name'):
            branch = Branch.objects.filter(tenant=request.tenant, name__iexact=data['branch_name'].strip()).first()
            if branch is None:
                raise AppBaseException('Selected branch name was not found in this business.', code='INVALID_BRANCH', status_code=400)
            emp.branch = branch

        emp.save()
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_200_OK)


class EmployeeStatusView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('employees.deactivate',)

    @extend_schema(
        tags=['Employees'],
        operation_id='tenants_employees_status_update',
        request=EmployeeStatusSerializer,
        responses={200: EmployeeSerializer},
    )
    def patch(self, request: Request, tenant_id: str, employee_id: str) -> Response:
        emp = (
            BusinessMembership.objects.select_related('user', 'role', 'branch')
            .filter(id=employee_id, tenant=request.tenant)
            .first()
        )
        if emp is None:
            raise AppBaseException('Employee not found.', code='EMPLOYEE_NOT_FOUND', status_code=404)

        serializer = EmployeeStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        next_status = serializer.validated_data['status']

        if emp.is_owner and next_status != BusinessMembership.Status.ACTIVE:
            raise AppBaseException(
                'Business Owner account cannot be deactivated.',
                code='OWNER_DEACTIVATE_FORBIDDEN',
                status_code=400,
            )

        emp.status = next_status
        emp.save(update_fields=['status', 'updated_at'])
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_200_OK)


class TenantInvitationListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('invitations.view',),
        'POST': ('invitations.create',),
    }

    @extend_schema(
        tags=['Invitations'],
        operation_id='tenants_invitations_list',
        responses={200: InvitationSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        invites = BusinessInvitation.objects.select_related('tenant', 'role', 'invited_by').filter(
            tenant=request.tenant
        )
        return Response(InvitationSerializer(invites, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Invitations'],
        operation_id='tenants_invitations_create',
        request=CreateInvitationSerializer,
        responses={201: InvitationSerializer},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateInvitationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = Role.objects.filter(
            id=serializer.validated_data['role_id'],
            tenant=request.tenant,
        ).first()
        if role is None:
            raise AppBaseException('Role not found in this tenant.', code='INVALID_ROLE', status_code=400)

        invite, join_link, delivery_message = create_invitation_for_tenant(
            tenant=request.tenant,
            invited_by=request.user,
            role=role,
            data=serializer.validated_data,
        )
        return Response(
            InvitationSerializer(
                invite,
                context={'join_link': join_link, 'delivery_message': delivery_message},
            ).data,
            status=status.HTTP_201_CREATED,
        )


class TenantInvitationRevokeView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('invitations.revoke',)

    @extend_schema(
        tags=['Invitations'],
        operation_id='tenants_invitations_revoke',
        request=None,
        responses={200: InvitationSerializer},
    )
    def post(self, request: Request, tenant_id: str, invitation_id: str) -> Response:
        invite = BusinessInvitation.objects.filter(id=invitation_id, tenant=request.tenant).first()
        if invite is None:
            raise AppBaseException('Invitation not found.', code='INVITATION_NOT_FOUND', status_code=404)
        if invite.status != BusinessInvitation.Status.PENDING:
            raise AppBaseException(
                'Only pending invitations can be revoked.',
                code='INVITATION_NOT_PENDING',
                status_code=400,
            )
        invite.status = BusinessInvitation.Status.REVOKED
        invite.save(update_fields=['status', 'updated_at'])
        return Response(InvitationSerializer(invite).data, status=status.HTTP_200_OK)


class TenantInvitationResendView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('invitations.create',)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'tenant_invitation_resend'

    @extend_schema(
        tags=['Invitations'],
        operation_id='tenants_invitations_resend',
        request=None,
        responses={200: InvitationSerializer},
    )
    def post(self, request: Request, tenant_id: str, invitation_id: str) -> Response:
        invite, join_link, delivery_message = resend_invitation_for_tenant(
            tenant=request.tenant,
            invitation_id=invitation_id,
        )
        return Response(
            InvitationSerializer(
                invite,
                context={'join_link': join_link, 'delivery_message': delivery_message},
            ).data,
            status=status.HTTP_200_OK,
        )


class InvitationLookupView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Invitations'],
        operation_id='invitations_lookup',
        responses={
            200: inline_serializer(
                'InvitationLookupResponse',
                fields={
                    'invitation': InvitationSerializer(),
                    'can_accept': drf_serializers.BooleanField(),
                    'reason': drf_serializers.CharField(allow_null=True),
                },
            )
        },
    )
    def get(self, request: Request, code: str) -> Response:
        invite = BusinessInvitation.find_by_raw_token(code)
        if invite is None:
            raise AppBaseException('Invitation code was not found.', code='INVITATION_NOT_FOUND', status_code=404)

        if invite.status == BusinessInvitation.Status.PENDING and invite.is_expired:
            invite.status = BusinessInvitation.Status.EXPIRED
            invite.save(update_fields=['status', 'updated_at'])

        can_accept = (
            invite.status == BusinessInvitation.Status.PENDING
            and request.user.email.strip().lower() == invite.invitee_email.strip().lower()
            and invite.tenant.status != Tenant.Status.SUSPENDED
        )
        reason = None
        if invite.status != BusinessInvitation.Status.PENDING:
            reason = f'Invitation is {invite.status}.'
        elif request.user.email.strip().lower() != invite.invitee_email.strip().lower():
            reason = 'Signed-in account email does not match the invited recipient.'

        return Response(
            {
                'invitation': InvitationSerializer(invite).data,
                'can_accept': can_accept,
                'reason': reason,
            },
            status=status.HTTP_200_OK,
        )


class InvitationAcceptView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Invitations'],
        operation_id='invitations_accept',
        request=None,
        responses={
            200: inline_serializer(
                'InvitationAcceptResponse',
                fields={
                    'invitation': InvitationSerializer(),
                    'membership': UserBusinessMembershipSerializer(),
                },
            )
        },
    )
    def post(self, request: Request, code: str) -> Response:
        invite, membership = accept_business_invitation(user=request.user, invite_code=code)
        return Response(
            {
                'invitation': InvitationSerializer(invite).data,
                'membership': UserBusinessMembershipSerializer(membership).data,
            },
            status=status.HTTP_200_OK,
        )


class InvitationRejectView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Invitations'],
        operation_id='invitations_reject',
        request=None,
        responses={
            200: inline_serializer(
                'InvitationRejectResponse',
                fields={'invitation': InvitationSerializer()},
            )
        },
    )
    @transaction.atomic
    def post(self, request: Request, code: str) -> Response:
        invite = BusinessInvitation.find_by_raw_token(code, for_update=True)
        if invite is None:
            raise AppBaseException('Invitation code was not found.', code='INVITATION_NOT_FOUND', status_code=404)
        if invite.status == BusinessInvitation.Status.PENDING and invite.is_expired:
            invite.status = BusinessInvitation.Status.EXPIRED
            invite.save(update_fields=['status', 'updated_at'])
        if request.user.email.strip().lower() != invite.invitee_email.strip().lower():
            raise AppBaseException(
                'Signed-in account email does not match the invited recipient.',
                code='INVITATION_EMAIL_MISMATCH',
                status_code=403,
            )
        if invite.status != BusinessInvitation.Status.PENDING:
            raise AppBaseException('Invitation is no longer pending.', code='INVITATION_NOT_PENDING', status_code=400)

        invite.status = BusinessInvitation.Status.REJECTED
        invite.save(update_fields=['status', 'updated_at'])
        return Response({'invitation': InvitationSerializer(invite).data}, status=status.HTTP_200_OK)


class BusinessSettingsView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.view',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_retrieve',
        responses={200: BusinessSettingsSerializer},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        prefs = get_or_create_notification_preferences(request.tenant)
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )


class BusinessSettingsGeneralView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.update',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_general_update',
        request=UpdateSettingsGeneralSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateSettingsGeneralSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(request.tenant, field, value)
        request.tenant.save()
        prefs = get_or_create_notification_preferences(request.tenant)
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )


class BusinessSettingsAddressView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.update',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_address_update',
        request=UpdateSettingsAddressSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateSettingsAddressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(request.tenant, field, value)
        request.tenant.save()
        prefs = get_or_create_notification_preferences(request.tenant)
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )


class BusinessSettingsTaxView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.update',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_tax_update',
        request=UpdateSettingsTaxSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateSettingsTaxSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(request.tenant, field, value)
        request.tenant.save()
        prefs = get_or_create_notification_preferences(request.tenant)
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )


class BusinessSettingsRegionalView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.update',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_regional_update',
        request=UpdateSettingsRegionalSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateSettingsRegionalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(request.tenant, field, value)
        request.tenant.save()
        prefs = get_or_create_notification_preferences(request.tenant)
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )


class BusinessSettingsNotificationsView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('settings.update',)

    @extend_schema(
        tags=['Settings'],
        operation_id='tenants_settings_notifications_update',
        request=UpdateSettingsNotificationsSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateSettingsNotificationsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        prefs = get_or_create_notification_preferences(request.tenant)
        for field, value in serializer.validated_data.items():
            setattr(prefs, field, value)
        prefs.save()
        return Response(
            build_business_settings_payload(request.tenant, prefs),
            status=status.HTTP_200_OK,
        )
