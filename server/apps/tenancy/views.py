from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.rbac.models import Role
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import Branch, BusinessInvitation, BusinessMembership, Tenant
from .serializers import (
    BranchSerializer,
    BranchWriteSerializer,
    CreateInvitationSerializer,
    CreateTenantSerializer,
    EmployeeSerializer,
    EmployeeStatusSerializer,
    InvitationSerializer,
    TenantSerializer,
    UpdateEmployeeSerializer,
    UserBusinessMembershipSerializer,
)
from .services import (
    accept_business_invitation,
    create_invitation_for_tenant,
    create_tenant_with_defaults,
)


class TenantListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=['Tenants'], responses={200: UserBusinessMembershipSerializer(many=True)})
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

    @extend_schema(tags=['Tenants'], request=CreateTenantSerializer, responses={201: OpenApiTypes.OBJECT})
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

    @extend_schema(tags=['Tenants'], responses={200: TenantSerializer})
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(TenantSerializer(request.tenant).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Tenants'], responses={200: TenantSerializer})
    def patch(self, request: Request, tenant_id: str) -> Response:
        tenant: Tenant = request.tenant
        body = dict(request.data)
        address = body.get('address') if isinstance(body.get('address'), dict) else {}
        reg = body.get('registration') if isinstance(body.get('registration'), dict) else {}
        prefs = body.get('preferences') if isinstance(body.get('preferences'), dict) else {}

        merged = {**address, **reg, **prefs, **body}
        editable_fields = (
            'name',
            'legal_name',
            'logo_url',
            'business_type',
            'category',
            'description',
            'email',
            'phone',
            'website',
            'contact_person',
            'address_line1',
            'address_line2',
            'city',
            'state',
            'country',
            'postal_code',
            'tax_registration_type',
            'gstin',
            'pan',
            'registration_number',
            'currency',
            'timezone',
            'financial_year_start',
            'date_format',
            'time_format',
        )
        for field in editable_fields:
            if field in merged and merged[field] is not None:
                setattr(tenant, field, str(merged[field]).strip())

        tenant.save()
        return Response(TenantSerializer(tenant).data, status=status.HTTP_200_OK)


class BranchListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('branches.view',),
        'POST': ('branches.create',),
    }

    @extend_schema(tags=['Branches'], responses={200: BranchSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        branches = Branch.objects.filter(tenant=request.tenant)
        return Response(BranchSerializer(branches, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Branches'], request=BranchWriteSerializer, responses={201: BranchSerializer})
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

    @extend_schema(tags=['Branches'], responses={200: BranchSerializer})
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

    @extend_schema(tags=['Branches'], responses={200: OpenApiTypes.OBJECT})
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

    @extend_schema(tags=['Employees'], responses={200: OpenApiTypes.OBJECT})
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

    @extend_schema(tags=['Employees'], responses={200: EmployeeSerializer})
    def get(self, request: Request, tenant_id: str, employee_id: str) -> Response:
        emp = self._get_emp(request.tenant, employee_id)
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Employees'], request=UpdateEmployeeSerializer, responses={200: EmployeeSerializer})
    def patch(self, request: Request, tenant_id: str, employee_id: str) -> Response:
        emp = self._get_emp(request.tenant, employee_id)
        serializer = UpdateEmployeeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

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

        if 'branch_id' in data and data['branch_id']:
            branch = Branch.objects.filter(id=data['branch_id'], tenant=request.tenant).first()
            if branch is None:
                raise AppBaseException('Branch does not belong to this tenant.', code='INVALID_BRANCH', status_code=400)
            emp.branch = branch
        elif data.get('branch_name'):
            branch = Branch.objects.filter(tenant=request.tenant, name__iexact=data['branch_name'].strip()).first()
            if branch:
                emp.branch = branch

        emp.save()
        return Response(EmployeeSerializer(emp).data, status=status.HTTP_200_OK)


class EmployeeStatusView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('employees.deactivate',)

    @extend_schema(tags=['Employees'], request=EmployeeStatusSerializer, responses={200: EmployeeSerializer})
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

    @extend_schema(tags=['Invitations'], responses={200: InvitationSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        invites = BusinessInvitation.objects.select_related('tenant', 'role', 'invited_by').filter(
            tenant=request.tenant
        )
        return Response(InvitationSerializer(invites, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Invitations'], request=CreateInvitationSerializer, responses={201: InvitationSerializer})
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateInvitationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = Role.objects.filter(
            id=serializer.validated_data['role_id'],
            tenant=request.tenant,
        ).first()
        if role is None:
            raise AppBaseException('Role not found in this tenant.', code='INVALID_ROLE', status_code=400)

        invite = create_invitation_for_tenant(
            tenant=request.tenant,
            invited_by=request.user,
            role=role,
            data=serializer.validated_data,
        )
        return Response(InvitationSerializer(invite).data, status=status.HTTP_201_CREATED)


class TenantInvitationRevokeView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('invitations.revoke',)

    @extend_schema(tags=['Invitations'], responses={200: InvitationSerializer})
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

    @extend_schema(tags=['Invitations'], responses={200: InvitationSerializer})
    def post(self, request: Request, tenant_id: str, invitation_id: str) -> Response:
        invite = BusinessInvitation.objects.filter(id=invitation_id, tenant=request.tenant).first()
        if invite is None:
            raise AppBaseException('Invitation not found.', code='INVITATION_NOT_FOUND', status_code=404)
        if invite.status not in (BusinessInvitation.Status.PENDING, BusinessInvitation.Status.EXPIRED):
            raise AppBaseException(
                'Only pending or expired invitations can be resent.',
                code='INVITATION_CANNOT_RESEND',
                status_code=400,
            )
        invite.status = BusinessInvitation.Status.PENDING
        invite.expires_at = timezone.now() + timezone.timedelta(days=7)
        invite.save(update_fields=['status', 'expires_at', 'updated_at'])
        return Response(InvitationSerializer(invite).data, status=status.HTTP_200_OK)


class InvitationLookupView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=['Invitations'], responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, code: str) -> Response:
        invite = (
            BusinessInvitation.objects.select_related('tenant', 'role', 'invited_by')
            .filter(invite_code__iexact=code.strip())
            .first()
        )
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

    @extend_schema(tags=['Invitations'], responses={200: OpenApiTypes.OBJECT})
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

    @extend_schema(tags=['Invitations'], responses={200: OpenApiTypes.OBJECT})
    def post(self, request: Request, code: str) -> Response:
        invite = BusinessInvitation.objects.filter(invite_code__iexact=code.strip()).first()
        if invite is None:
            raise AppBaseException('Invitation code was not found.', code='INVITATION_NOT_FOUND', status_code=404)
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
