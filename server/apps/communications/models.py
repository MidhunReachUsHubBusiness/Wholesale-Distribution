from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class CommunicationChannelConfig(TimeStampedModel):
    class Channel(models.TextChoices):
        EMAIL = 'email', 'Email'
        SMS = 'sms', 'SMS'
        WHATSAPP = 'whatsapp', 'WhatsApp'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='communication_providers')
    channel = models.CharField(max_length=16, choices=Channel.choices)
    display_provider_name = models.CharField(max_length=160)
    is_mock_provider = models.BooleanField(default=True)
    provider_mode = models.CharField(max_length=32, default='mock_simulated')
    enabled = models.BooleanField(default=True)
    sender_identifier = models.CharField(max_length=160)
    business_account_label = models.CharField(max_length=160, blank=True, default='')
    supported_templates = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = 'communications_channel_config'
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'channel'], name='uq_comm_cfg_tenant_channel'),
        ]


class RecipientConsent(TimeStampedModel):
    class RecipientType(models.TextChoices):
        CUSTOMER = 'customer', 'Customer'
        SUPPLIER = 'supplier', 'Supplier'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='recipient_consents')
    recipient_type = models.CharField(max_length=16, choices=RecipientType.choices)
    recipient_id = models.UUIDField(db_index=True)
    recipient_name = models.CharField(max_length=200)
    contact_summary = models.CharField(max_length=180, blank=True, default='')
    email_opt_in = models.BooleanField(default=True)
    sms_opt_in = models.BooleanField(default=False)
    whatsapp_opt_in = models.BooleanField(default=True)

    class Meta:
        db_table = 'communications_recipient_consent'
        ordering = ('recipient_name',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'recipient_type', 'recipient_id'], name='uq_comm_consent_party'),
        ]


class CommunicationLog(TimeStampedModel):
    class DeliveryStatus(models.TextChoices):
        QUEUED = 'queued', 'Queued'
        MOCK_SENT = 'mock_sent', 'Mock Sent'
        FAILED = 'failed', 'Failed'
        SKIPPED = 'skipped', 'Skipped'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='communication_logs')
    message_number = models.CharField(max_length=64)
    recipient_type = models.CharField(max_length=16)
    recipient_id = models.CharField(max_length=64)
    recipient_name = models.CharField(max_length=200)
    recipient_contact = models.CharField(max_length=180)
    channel = models.CharField(max_length=16, db_index=True)
    delivery_status = models.CharField(max_length=16, choices=DeliveryStatus.choices, default=DeliveryStatus.MOCK_SENT, db_index=True)
    is_mock_delivery = models.BooleanField(default=True)
    provider_label = models.CharField(max_length=160)
    template_code = models.CharField(max_length=80)
    subject = models.CharField(max_length=255)
    body_preview = models.TextField()
    source_event_type = models.CharField(max_length=80, blank=True, default='')
    source_entity_id = models.CharField(max_length=80, blank=True, default='')
    source_document_number = models.CharField(max_length=80, blank=True, default='')
    automation_execution_id = models.CharField(max_length=80, blank=True, default='')
    failure_reason = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'communications_log'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'message_number'], name='uq_comm_log_tenant_num'),
        ]


class CustomerFollowUpTask(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = 'open', 'Open'
        COMPLETED = 'completed', 'Completed'
        DISMISSED = 'dismissed', 'Dismissed'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='follow_up_tasks')
    task_number = models.CharField(max_length=64)
    customer = models.ForeignKey('customers.Customer', on_delete=models.CASCADE, related_name='follow_up_tasks')
    assigned_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    assigned_employee_name = models.CharField(max_length=160, blank=True, default='')
    reason = models.TextField()
    last_order_date = models.DateField(null=True, blank=True)
    inactivity_days = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN, db_index=True)
    created_by_automation_rule_id = models.UUIDField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'communications_followup_task'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'task_number'], name='uq_comm_fup_tenant_num'),
        ]
