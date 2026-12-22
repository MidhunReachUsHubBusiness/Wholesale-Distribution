"""
Transactional multi-tenant business onboarding, membership switching, employee updates,
and invitation lifecycle services.
"""

import secrets

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.accounts.email import is_dev_email_fallback_active
from apps.rbac.services import provision_default_roles_for_tenant
from shared.exceptions import AppBaseException, EmailDeliveryError

from .email import build_invitation_join_link, send_invitation_email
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


def _attempt_invitation_delivery(
    *,
    invitation: BusinessInvitation,
    raw_token: str,
) -> tuple[str, str | None, str]:
    """
    Deliver an invitation email synchronously via the backend mailer, or return a safe
    development fallback link when SMTP is unconfigured under DEBUG=True.
    """
    if is_dev_email_fallback_active():
        dev_msg = (
            'SMTP is not configured in development; email was not sent. '
            'Share the dev invite link below to test onboarding.'
        )
        join_link = build_invitation_join_link(raw_token, allow_relative=True)
        return BusinessInvitation.DeliveryStatus.DEV_FALLBACK, join_link, dev_msg

    try:
        send_invitation_email(invitation=invitation, raw_token=raw_token)
    except EmailDeliveryError as exc:
        err_text = str(exc.detail or 'Email delivery failed.')[:255]
        return (
            BusinessInvitation.DeliveryStatus.FAILED,
            None,
            f'Invitation saved, but email delivery failed. {err_text}',
        )

    return (
        BusinessInvitation.DeliveryStatus.SENT,
        None,
        f'Invitation email sent to {invitation.invitee_email}.',
    )


def create_invitation_for_tenant(
    *,
    tenant: Tenant,
    invited_by,
    role,
    data: dict,
) -> tuple[BusinessInvitation, str | None, str]:
    if role.tenant_id != tenant.id:
        raise AppBaseException('Selected role does not belong to this tenant.', code='INVALID_ROLE', status_code=400)
    if not role.is_active:
        raise AppBaseException('Cannot invite members to an inactive role.', code='INACTIVE_ROLE', status_code=400)

    invitee_email = str(data['invitee_email']).strip().lower()
    now = timezone.now()
    expiry_days = int(getattr(settings, 'INVITATION_EXPIRY_DAYS', 7))
    raw_token, token_hash, masked_code = BusinessInvitation.build_token_pair()

    with transaction.atomic():
        # Serialize concurrent invitation creates on the tenant to avoid duplicate pending rows.
        Tenant.objects.select_for_update().get(id=tenant.id)
        if BusinessMembership.objects.filter(tenant=tenant, user__email__iexact=invitee_email).exists():
            raise AppBaseException(
                'A team member with this email already belongs to this business.',
                code='ALREADY_A_MEMBER',
                status_code=409,
            )

        BusinessInvitation.objects.filter(
            tenant=tenant,
            invitee_email__iexact=invitee_email,
            status=BusinessInvitation.Status.PENDING,
            expires_at__lte=now,
        ).update(status=BusinessInvitation.Status.EXPIRED, updated_at=now)

        if BusinessInvitation.objects.filter(
            tenant=tenant,
            invitee_email__iexact=invitee_email,
            status=BusinessInvitation.Status.PENDING,
            expires_at__gt=now,
        ).exists():
            raise AppBaseException(
                'An active pending invitation already exists for this email address.',
                code='INVITATION_ALREADY_PENDING',
                status_code=409,
            )

        invitation = BusinessInvitation.objects.create(
            tenant=tenant,
            invitee_name=str(data['invitee_name']).strip(),
            invitee_email=invitee_email,
            invitee_phone=str(data.get('invitee_phone') or '').strip(),
            department=str(data.get('department') or 'Operations').strip(),
            role=role,
            invited_by=invited_by,
            message=str(data.get('message') or '').strip(),
            invite_code=masked_code,
            token_hash=token_hash,
            status=BusinessInvitation.Status.PENDING,
            delivery_status=BusinessInvitation.DeliveryStatus.PENDING,
            expires_at=now + timezone.timedelta(days=expiry_days),
        )

    delivery_status, join_link, delivery_message = _attempt_invitation_delivery(
        invitation=invitation,
        raw_token=raw_token,
    )
    invitation.delivery_status = delivery_status
    invitation.delivery_attempts = invitation.delivery_attempts + 1
    if delivery_status == BusinessInvitation.DeliveryStatus.SENT:
        invitation.delivery_error = ''
        invitation.last_sent_at = timezone.now()
    elif delivery_status == BusinessInvitation.DeliveryStatus.DEV_FALLBACK:
        invitation.delivery_error = 'SMTP is not configured in local development; email was not sent.'
    else:
        invitation.delivery_error = 'Email delivery failed. Check SMTP configuration and resend.'
    invitation.save(
        update_fields=[
            'delivery_status',
            'delivery_error',
            'last_sent_at',
            'delivery_attempts',
            'updated_at',
        ]
    )
    return invitation, join_link, delivery_message


def resend_invitation_for_tenant(
    *,
    tenant: Tenant,
    invitation_id: str,
) -> tuple[BusinessInvitation, str | None, str]:
    now = timezone.now()
    expiry_days = int(getattr(settings, 'INVITATION_EXPIRY_DAYS', 7))
    cooldown_seconds = int(getattr(settings, 'INVITATION_RESEND_COOLDOWN_SECONDS', 30))

    with transaction.atomic():
        invitation = (
            BusinessInvitation.objects.select_for_update()
            .select_related('tenant', 'role', 'invited_by')
            .filter(id=invitation_id, tenant=tenant)
            .first()
        )
        if invitation is None:
            raise AppBaseException('Invitation not found.', code='INVITATION_NOT_FOUND', status_code=404)
        if invitation.status not in (
            BusinessInvitation.Status.PENDING,
            BusinessInvitation.Status.EXPIRED,
        ):
            raise AppBaseException(
                'Only pending or expired invitations can be resent.',
                code='INVITATION_CANNOT_RESEND',
                status_code=400,
            )
        if not invitation.role.is_active or invitation.role.tenant_id != tenant.id:
            raise AppBaseException(
                'Cannot resend invitation for an inactive role.',
                code='INACTIVE_ROLE',
                status_code=400,
            )
        if (
            cooldown_seconds > 0
            and invitation.delivery_status == BusinessInvitation.DeliveryStatus.SENT
            and invitation.last_sent_at is not None
        ):
            elapsed = (now - invitation.last_sent_at).total_seconds()
            if elapsed < cooldown_seconds:
                wait_seconds = max(1, int(cooldown_seconds - elapsed))
                raise AppBaseException(
                    f'Please wait {wait_seconds} seconds before resending this invitation.',
                    code='INVITATION_RESEND_RATE_LIMITED',
                    status_code=429,
                )

        raw_token, new_token_hash, new_masked_code = BusinessInvitation.build_token_pair()
        new_expires_at = now + timezone.timedelta(days=expiry_days)
        # Render new expiry inside the outgoing email without committing token rotation until delivery outcome is known.
        invitation.expires_at = new_expires_at

    delivery_status, join_link, delivery_message = _attempt_invitation_delivery(
        invitation=invitation,
        raw_token=raw_token,
    )

    with transaction.atomic():
        locked = (
            BusinessInvitation.objects.select_for_update()
            .select_related('tenant', 'role', 'invited_by')
            .get(id=invitation.id)
        )
        locked.delivery_status = delivery_status
        locked.delivery_attempts = locked.delivery_attempts + 1

        if delivery_status in (
            BusinessInvitation.DeliveryStatus.SENT,
            BusinessInvitation.DeliveryStatus.DEV_FALLBACK,
        ):
            locked.token_hash = new_token_hash
            locked.invite_code = new_masked_code
            locked.status = BusinessInvitation.Status.PENDING
            locked.expires_at = new_expires_at
            if delivery_status == BusinessInvitation.DeliveryStatus.SENT:
                locked.delivery_error = ''
                locked.last_sent_at = timezone.now()
            else:
                locked.delivery_error = 'SMTP is not configured in local development; email was not sent.'
            locked.save(
                update_fields=[
                    'token_hash',
                    'invite_code',
                    'status',
                    'expires_at',
                    'delivery_status',
                    'delivery_error',
                    'last_sent_at',
                    'delivery_attempts',
                    'updated_at',
                ]
            )
        else:
            locked.delivery_error = 'Email delivery failed. Check SMTP configuration and resend.'
            locked.save(
                update_fields=[
                    'delivery_status',
                    'delivery_error',
                    'delivery_attempts',
                    'updated_at',
                ]
            )
            delivery_message = (
                'Could not deliver invitation email. Check SMTP configuration and try again.'
            )

    return locked, join_link, delivery_message


@transaction.atomic
def accept_business_invitation(*, user, invite_code: str) -> tuple[BusinessInvitation, BusinessMembership]:
    invitation = BusinessInvitation.find_by_raw_token(invite_code, for_update=True)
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
