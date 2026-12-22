import re

from django.db import transaction

from apps.core.services import next_document_number
from apps.customers.models import Customer
from apps.notifications.models import Notification
from apps.suppliers.models import Supplier
from apps.tenancy.models import BusinessMembership, Tenant, TenantNotificationPreference
from shared.exceptions import AppBaseException

from .models import (
    CommunicationChannelConfig,
    CommunicationLog,
    RecipientConsent,
)

_GSTIN_RE = re.compile(r'\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[Z\d][A-Z\d]\b', re.IGNORECASE)
_PAN_RE = re.compile(r'\b[A-Z]{5}\d{4}[A-Z]\b', re.IGNORECASE)
_LONG_DIGITS_RE = re.compile(r'\b(?:\d[\s-]?){11,18}\b')
_SECRET_RE = re.compile(r'(bearer\s+[a-z0-9._-]+|sk_[a-z0-9]+|token[=:]\S+)', re.IGNORECASE)

DEFAULT_CHANNEL_SPECS: tuple[dict, ...] = (
    {
        'channel': CommunicationChannelConfig.Channel.WHATSAPP,
        'display_provider_name': 'WhatsApp Business Cloud API (Mock Boundary)',
        'sender_identifier': '+91 90000 00000',
        'business_account_label': 'Sandbox WABA Mock',
        'supported_templates': [
            'order_confirmation',
            'shipment_dispatched',
            'delivery_confirmed',
            'payment_reminder',
            'operational_update',
        ],
    },
    {
        'channel': CommunicationChannelConfig.Channel.EMAIL,
        'display_provider_name': 'Transactional Email SMTP (Mock Boundary)',
        'sender_identifier': 'noreply@vantix.local',
        'business_account_label': 'Sandbox Email Relay Mock',
        'supported_templates': [
            'invoice_issued',
            'order_confirmation',
            'shipment_dispatched',
            'payment_reminder',
            'operational_update',
        ],
    },
    {
        'channel': CommunicationChannelConfig.Channel.SMS,
        'display_provider_name': 'DLT SMS Gateway (Mock Boundary)',
        'sender_identifier': 'VANTIX',
        'business_account_label': 'Sandbox SMS Route Mock',
        'supported_templates': [
            'shipment_dispatched',
            'delivery_otp_mock',
            'payment_reminder',
            'operational_update',
        ],
    },
)


def sanitize_notification_message(raw_text: str) -> str:
    cleaned = _GSTIN_RE.sub('[REDACTED-TAX-ID]', raw_text or '')
    cleaned = _PAN_RE.sub('[REDACTED-PAN]', cleaned)
    cleaned = _LONG_DIGITS_RE.sub(
        lambda m: f"****{re.sub(r'\\D', '', m.group(0))[-4:]}",
        cleaned,
    )
    cleaned = _SECRET_RE.sub('[REDACTED-SECRET]', cleaned)
    return cleaned.strip()


@transaction.atomic
def ensure_default_channel_configs(tenant: Tenant) -> dict[str, CommunicationChannelConfig]:
    existing = {
        c.channel: c for c in CommunicationChannelConfig.objects.filter(tenant=tenant)
    }
    to_create = []
    for spec in DEFAULT_CHANNEL_SPECS:
        ch = spec['channel']
        if ch not in existing:
            to_create.append(
                CommunicationChannelConfig(
                    tenant=tenant,
                    channel=ch,
                    display_provider_name=spec['display_provider_name'],
                    is_mock_provider=True,
                    provider_mode='mock_simulated',
                    enabled=True,
                    sender_identifier=spec['sender_identifier'],
                    business_account_label=spec['business_account_label'],
                    supported_templates=spec['supported_templates'],
                )
            )
    if to_create:
        CommunicationChannelConfig.objects.bulk_create(to_create, ignore_conflicts=True)
        existing = {
            c.channel: c for c in CommunicationChannelConfig.objects.filter(tenant=tenant)
        }
    return existing


def _is_pref_enabled(
    prefs: TenantNotificationPreference | None,
    channel: str,
    preference_category: str = 'system',
) -> bool:
    if prefs is None:
        return True
    if channel == 'in_app' and not prefs.in_app_notifications:
        return False
    if channel == 'email' and not prefs.email_notifications:
        return False
    if preference_category == 'order' and not prefs.order_notifications:
        return False
    if preference_category == 'payment' and not prefs.payment_notifications:
        return False
    if preference_category == 'employee' and not prefs.employee_notifications:
        return False
    if preference_category == 'system' and not prefs.system_notifications:
        return False
    return True


@transaction.atomic
def dispatch_external_mock_communication(
    *,
    tenant: Tenant,
    recipient_type: str,
    recipient_id,
    channel: str,
    template_code: str,
    subject: str,
    message_body: str,
    preference_category: str = 'order',
    source_event_type: str = '',
    source_entity_id: str = '',
    source_document_number: str = '',
    automation_execution_id: str = '',
    actor_name: str = 'System',
) -> CommunicationLog:
    if recipient_type == 'customer':
        recipient = Customer.objects.filter(id=recipient_id, tenant=tenant).first()
    else:
        recipient = Supplier.objects.filter(id=recipient_id, tenant=tenant).first()
    if recipient is None:
        raise AppBaseException(
            'Recipient does not belong to the active business.',
            code='RECIPIENT_NOT_FOUND',
            status_code=404,
        )

    providers = ensure_default_channel_configs(tenant)
    provider = providers.get(channel)
    consent = RecipientConsent.objects.filter(
        tenant=tenant,
        recipient_type=recipient_type,
        recipient_id=recipient.id,
    ).first()
    prefs = TenantNotificationPreference.objects.filter(tenant=tenant).first()

    contact = (recipient.email or '').strip() if channel == 'email' else (recipient.phone or '').strip()
    delivery_status = CommunicationLog.DeliveryStatus.MOCK_SENT
    failure_reason = ''

    if provider is None or not provider.enabled:
        delivery_status = CommunicationLog.DeliveryStatus.SKIPPED
        failure_reason = f'PROVIDER_DISABLED: Mock {channel} channel is disabled for this business.'
    elif not _is_pref_enabled(prefs, channel, preference_category):
        delivery_status = CommunicationLog.DeliveryStatus.SKIPPED
        failure_reason = (
            f'TENANT_PREF_DISABLED: Business notification settings disabled '
            f'{channel}/{preference_category} alerts.'
        )
    elif consent is not None and (
        (channel == 'email' and not consent.email_opt_in)
        or (channel == 'sms' and not consent.sms_opt_in)
        or (channel == 'whatsapp' and not consent.whatsapp_opt_in)
    ):
        delivery_status = CommunicationLog.DeliveryStatus.SKIPPED
        failure_reason = f'RECIPIENT_OPTED_OUT: Recipient opted out of {channel} messages.'
    elif len(contact) < 5:
        delivery_status = CommunicationLog.DeliveryStatus.FAILED
        failure_reason = (
            f'MISSING_CONTACT: Recipient has no valid '
            f'{"email address" if channel == "email" else "phone number"}.'
        )

    clean_subject = sanitize_notification_message(subject)
    clean_body = sanitize_notification_message(message_body)
    preview = (
        f'[MOCK {channel.upper()}] {clean_body}'
        if delivery_status == CommunicationLog.DeliveryStatus.MOCK_SENT
        else clean_body
    )

    return CommunicationLog.objects.create(
        tenant=tenant,
        message_number=next_document_number(tenant, 'MSG'),
        recipient_type=recipient_type,
        recipient_id=str(recipient.id),
        recipient_name=recipient.name,
        recipient_contact=contact or 'Not on file',
        channel=channel,
        delivery_status=delivery_status,
        is_mock_delivery=True,
        provider_label=provider.display_provider_name if provider else f'{channel.upper()} (Mock Boundary)',
        template_code=template_code or 'operational_update',
        subject=clean_subject[:255],
        body_preview=preview,
        source_event_type=source_event_type,
        source_entity_id=str(source_entity_id or ''),
        source_document_number=source_document_number,
        automation_execution_id=str(automation_execution_id or ''),
        failure_reason=failure_reason,
        created_by_name=actor_name,
    )


@transaction.atomic
def push_internal_employee_notification(
    *,
    tenant: Tenant,
    target_role_name: str = '',
    title: str,
    description: str,
    category: str = Notification.Category.AUTOMATION,
    preference_category: str = 'system',
    action_url: str = '/app/automation/executions',
    source_event_type: str = '',
    source_entity_id: str = '',
    source_document_number: str = '',
    automation_execution_id: str = '',
    actor_name: str = 'System',
) -> tuple[Notification | None, CommunicationLog]:
    prefs = TenantNotificationPreference.objects.filter(tenant=tenant).first()
    clean_title = sanitize_notification_message(title)
    clean_desc = sanitize_notification_message(description)

    members = BusinessMembership.objects.filter(
        tenant=tenant,
        status=BusinessMembership.Status.ACTIVE,
    ).select_related('user', 'role')
    if target_role_name:
        matching = [
            m
            for m in members
            if m.is_owner or (m.role and m.role.name.lower() == target_role_name.lower())
        ]
    else:
        matching = list(members)

    can_send = _is_pref_enabled(prefs, 'in_app', preference_category)
    notif = None
    if can_send:
        notif = Notification.objects.create(
            tenant=tenant,
            title=clean_title[:200],
            description=clean_desc,
            category=category,
            action_url=action_url,
            target_role_names=[target_role_name] if target_role_name else [],
            source_event_type=source_event_type,
            source_event_id=str(source_entity_id or ''),
        )

    first_emp = matching[0] if matching else None
    log = CommunicationLog.objects.create(
        tenant=tenant,
        message_number=next_document_number(tenant, 'MSG'),
        recipient_type='employee',
        recipient_id=str(first_emp.id) if first_emp else (target_role_name or 'role-group'),
        recipient_name=(
            f'{target_role_name} ({len(matching)} active)'
            if target_role_name
            else (first_emp.user.full_name or first_emp.user.email if first_emp else 'Workspace Team')
        ),
        recipient_contact='In-App Workspace Bell',
        channel='in_app',
        delivery_status=(
            CommunicationLog.DeliveryStatus.MOCK_SENT
            if can_send
            else CommunicationLog.DeliveryStatus.SKIPPED
        ),
        is_mock_delivery=True,
        provider_label='Workspace Internal Notification Bus',
        template_code='internal_role_alert',
        subject=clean_title[:255],
        body_preview=clean_desc,
        source_event_type=source_event_type,
        source_entity_id=str(source_entity_id or ''),
        source_document_number=source_document_number,
        automation_execution_id=str(automation_execution_id or ''),
        failure_reason='' if can_send else 'TENANT_PREF_DISABLED: In-App or category notification preference disabled.',
        created_by_name=actor_name,
    )
    return notif, log
