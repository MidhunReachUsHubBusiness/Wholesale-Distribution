"""
Transactional multi-tenant business onboarding, membership switching, employee updates,
and invitation lifecycle services.
"""

import secrets

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.rbac.services import provision_default_roles_for_tenant
from shared.exceptions import AppBaseException

from .models import (
    Branch,
    BusinessInvitation,
    BusinessMembership,
    Tenant,
    TenantNotificationPreference,
)


def get_or_create_notification_preferences(tenant: Tenant) -> TenantNotificationPreference:
    prefs, _ = TenantNotificationPreference.objects.get_or_create(tenant=tenant)
    return prefs


def _generate_unique_slug(name: str) -> str:
    base = slugify(name)[:120] or 'business'
    candidate = base
    while Tenant.objects.filter(slug=candidate).exists():
        candidate = f'{base[:110]}-{secrets.token_hex(3)}'
    return candidate


@transaction.atomic
def create_tenant_with_defaults(*, owner_user, data: dict) -> tuple[Tenant, Branch, BusinessMembership]:
    """
    Atomically provisions:
    1. Tenant record
    2. Primary Head Office Branch
    3. Seven default RBAC Roles & RolePermission links
    4. Business Owner BusinessMembership
    """
    name = str(data['name']).strip()
    legal_name = str(data.get('legal_name') or name).strip()

    tenant = Tenant.objects.create(
        name=name,
        legal_name=legal_name,
        slug=_generate_unique_slug(name),
        logo_url=str(data.get('logo_url') or '').strip(),
        business_type=str(data.get('business_type') or 'Wholesale Distributor').strip(),
        category=str(data.get('category') or 'FMCG & Consumer Goods').strip(),
        description=str(data.get('description') or '').strip(),
        email=str(data['email']).strip().lower(),
        phone=str(data['phone']).strip(),
        website=str(data.get('website') or '').strip(),
        contact_person=str(data.get('contact_person') or owner_user.full_name).strip(),
        address_line1=str(data['address_line1']).strip(),
        address_line2=str(data.get('address_line2') or '').strip(),
        city=str(data['city']).strip(),
        state=str(data['state']).strip(),
        country=str(data.get('country') or 'India').strip(),
        postal_code=str(data['postal_code']).strip(),
        tax_registration_type=str(
            data.get('tax_registration_type') or Tenant.TaxRegime.REGULAR_GST
        ),
        gstin=str(data.get('gstin') or '').strip().upper(),
        pan=str(data.get('pan') or '').strip().upper(),
        registration_number=str(data.get('registration_number') or '').strip(),
        currency=str(data.get('currency') or 'INR').strip(),
        timezone=str(data.get('timezone') or 'Asia/Kolkata').strip(),
        financial_year_start=str(data.get('financial_year_start') or 'April').strip(),
        date_format=str(data.get('date_format') or 'DD/MM/YYYY').strip(),
        time_format=str(data.get('time_format') or '12h').strip(),
        status=Tenant.Status.ACTIVE,
        created_by=owner_user,
        owner=owner_user,
    )

    primary_branch = Branch.objects.create(
        tenant=tenant,
        name='Head Office',
        code='HO-01',
        type=Branch.BranchType.HEAD_OFFICE,
        email=tenant.email,
        phone=tenant.phone,
        manager_name=tenant.contact_person,
        address_line1=tenant.address_line1,
        city=tenant.city,
        state=tenant.state,
        country=tenant.country,
        postal_code=tenant.postal_code,
        is_primary=True,
        status=Branch.Status.ACTIVE,
    )

    owner_role, _ = provision_default_roles_for_tenant(tenant)

    membership = BusinessMembership.objects.create(
        user=owner_user,
        tenant=tenant,
        role=owner_role,
        branch=primary_branch,
        department='Executive',
        status=BusinessMembership.Status.ACTIVE,
        is_owner=True,
    )

    TenantNotificationPreference.objects.create(tenant=tenant)

    from apps.notifications.models import Notification
    from apps.notifications.services import create_tenant_notification
    from apps.subscriptions.services import ensure_tenant_subscription

    ensure_tenant_subscription(tenant)
    create_tenant_notification(
        tenant=tenant,
        title='Workspace Initialized',
        description=f'{tenant.name} workspace, primary branch, and default RBAC roles are ready.',
        category=Notification.Category.BUSINESS,
        action_url='/app/dashboard',
        source_event_type='tenant.created',
        source_event_id=str(tenant.id),
    )

    return tenant, primary_branch, membership


@transaction.atomic
def create_invitation_for_tenant(
    *,
    tenant: Tenant,
    invited_by,
    role,
    data: dict,
) -> BusinessInvitation:
    if role.tenant_id != tenant.id:
        raise AppBaseException('Selected role does not belong to this tenant.', code='INVALID_ROLE', status_code=400)
    if not role.is_active:
        raise AppBaseException('Cannot invite members to an inactive role.', code='INACTIVE_ROLE', status_code=400)

    invitee_email = str(data['invitee_email']).strip().lower()
    if BusinessMembership.objects.filter(tenant=tenant, user__email__iexact=invitee_email).exists():
        raise AppBaseException(
            'A team member with this email already belongs to this business.',
            code='ALREADY_A_MEMBER',
            status_code=409,
        )
    if BusinessInvitation.objects.filter(
        tenant=tenant,
        invitee_email__iexact=invitee_email,
        status=BusinessInvitation.Status.PENDING,
        expires_at__gt=timezone.now(),
    ).exists():
        raise AppBaseException(
            'An active pending invitation already exists for this email address.',
            code='INVITATION_ALREADY_PENDING',
            status_code=409,
        )

    return BusinessInvitation.objects.create(
        tenant=tenant,
        invitee_name=str(data['invitee_name']).strip(),
        invitee_email=invitee_email,
        invitee_phone=str(data.get('invitee_phone') or '').strip(),
        department=str(data.get('department') or 'Operations').strip(),
        role=role,
        invited_by=invited_by,
        message=str(data.get('message') or '').strip(),
        status=BusinessInvitation.Status.PENDING,
        expires_at=timezone.now() + timezone.timedelta(days=7),
    )


@transaction.atomic
def accept_business_invitation(*, user, invite_code: str) -> tuple[BusinessInvitation, BusinessMembership]:
    invitation = (
        BusinessInvitation.objects.select_for_update()
        .select_related('tenant', 'role')
        .filter(invite_code__iexact=invite_code.strip())
        .first()
    )
    if invitation is None:
        raise AppBaseException('Invitation code was not found.', code='INVITATION_NOT_FOUND', status_code=404)

    if invitation.status == BusinessInvitation.Status.PENDING and invitation.is_expired:
        invitation.status = BusinessInvitation.Status.EXPIRED
        invitation.save(update_fields=['status', 'updated_at'])

    if invitation.status != BusinessInvitation.Status.PENDING:
        raise AppBaseException(
            f'This invitation cannot be accepted (current status: {invitation.status}).',
            code='INVITATION_NOT_PENDING',
            status_code=400,
        )

    if user.email.strip().lower() != invitation.invitee_email.strip().lower():
        raise AppBaseException(
            'Private invitation email does not match the signed-in user.',
            code='INVITATION_EMAIL_MISMATCH',
            status_code=403,
        )

    if invitation.tenant.status == Tenant.Status.SUSPENDED:
        raise AppBaseException(
            'Target business is currently suspended.',
            code='TENANT_SUSPENDED',
            status_code=403,
        )

    if not invitation.role.is_active or invitation.role.tenant_id != invitation.tenant_id:
        raise AppBaseException(
            'Assigned role on this invitation is no longer active.',
            code='INACTIVE_ROLE',
            status_code=400,
        )

    primary_branch = invitation.tenant.branches.filter(is_primary=True).first()
    membership, created = BusinessMembership.objects.get_or_create(
        user=user,
        tenant=invitation.tenant,
        defaults={
            'role': invitation.role,
            'branch': primary_branch,
            'invitation': invitation,
            'department': invitation.department,
            'status': BusinessMembership.Status.ACTIVE,
            'is_owner': False,
        },
    )
    if not created:
        membership.role = invitation.role
        membership.department = invitation.department
        membership.status = BusinessMembership.Status.ACTIVE
        membership.invitation = invitation
        membership.save()

    invitation.status = BusinessInvitation.Status.ACCEPTED
    invitation.accepted_at = timezone.now()
    invitation.accepted_by = user
    invitation.save(update_fields=['status', 'accepted_at', 'accepted_by', 'updated_at'])
    return invitation, membership
