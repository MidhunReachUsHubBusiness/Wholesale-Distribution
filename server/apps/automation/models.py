from django.db import models
from django.db.models import Q
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class DomainEvent(TimeStampedModel):
    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='domain_events')
    event_key = models.CharField(max_length=160)
    event_type = models.CharField(max_length=80, db_index=True)
    entity_type = models.CharField(max_length=64)
    entity_id = models.CharField(max_length=80, db_index=True)
    entity_number = models.CharField(max_length=80, blank=True, default='')
    actor_user_id = models.CharField(max_length=64, blank=True, default='')
    actor_name = models.CharField(max_length=160, default='System')
    correlation_id = models.CharField(max_length=80, db_index=True)
    causation_event_id = models.CharField(max_length=80, blank=True, default='')
    occurred_at = models.DateTimeField(default=timezone.now, db_index=True)
    payload = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'automation_domain_event'
        ordering = ('-occurred_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'event_key'], name='uq_auto_event_tenant_key'),
        ]


class AutomationRule(TimeStampedModel):
    class TriggerMode(models.TextChoices):
        EVENT = 'event', 'Event'
        SCHEDULED = 'scheduled', 'Scheduled'

    class ActionType(models.TextChoices):
        NOTIFY_EMPLOYEE_ROLE = 'notify_employee_role', 'Notify Employee Role'
        NOTIFY_CUSTOMER = 'notify_customer', 'Notify Customer'
        NOTIFY_SUPPLIER = 'notify_supplier', 'Notify Supplier'
        CREATE_PURCHASE_REQUISITION = 'create_purchase_requisition', 'Create Purchase Requisition'
        CREATE_CUSTOMER_FOLLOWUP = 'create_customer_followup', 'Create Customer Follow-up'
        UPDATE_ORDER_DELIVERY_STATUS = 'update_order_delivery_status', 'Update Order Delivery Status'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='automation_rules')
    rule_code = models.CharField(max_length=64)
    name = models.CharField(max_length=180)
    description = models.TextField(blank=True, default='')
    trigger_mode = models.CharField(max_length=16, choices=TriggerMode.choices, default=TriggerMode.EVENT)
    trigger_type = models.CharField(max_length=64, db_index=True)
    enabled = models.BooleanField(default=True, db_index=True)
    conditions = models.JSONField(default=dict, blank=True)
    action_type = models.CharField(max_length=40, choices=ActionType.choices)
    action_config = models.JSONField(default=dict, blank=True)
    schedule_config = models.JSONField(default=dict, blank=True)
    max_retries = models.PositiveIntegerField(default=3)
    execution_count = models.PositiveIntegerField(default=0)
    last_triggered_at = models.DateTimeField(null=True, blank=True)
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'automation_rule'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'rule_code'], name='uq_auto_rule_tenant_code'),
        ]


class AutomationExecution(TimeStampedModel):
    class Status(models.TextChoices):
        QUEUED = 'queued', 'Queued'
        RUNNING = 'running', 'Running'
        SUCCEEDED = 'succeeded', 'Succeeded'
        FAILED = 'failed', 'Failed'
        RETRYING = 'retrying', 'Retrying'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='automation_executions')
    execution_number = models.CharField(max_length=64)
    rule = models.ForeignKey(AutomationRule, on_delete=models.CASCADE, related_name='executions')
    event = models.ForeignKey(DomainEvent, on_delete=models.SET_NULL, null=True, blank=True, related_name='executions')
    trigger_mode = models.CharField(max_length=16)
    trigger_type = models.CharField(max_length=64)
    correlation_id = models.CharField(max_length=80)
    idempotency_key = models.CharField(max_length=200)
    source_entity_type = models.CharField(max_length=64)
    source_entity_id = models.CharField(max_length=80)
    source_reference = models.CharField(max_length=120, blank=True, default='')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.SUCCEEDED, db_index=True)
    attempt_count = models.PositiveIntegerField(default=1)
    max_retries = models.PositiveIntegerField(default=3)
    next_retry_at = models.DateTimeField(null=True, blank=True)
    failure_reason = models.TextField(blank=True, default='')
    outcome_summary = models.TextField(blank=True, default='')
    generated_action_refs = models.JSONField(default=list, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by_name = models.CharField(max_length=160, blank=True, default='')

    class Meta:
        db_table = 'automation_execution'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'execution_number'], name='uq_auto_exec_tenant_num'),
            models.UniqueConstraint(fields=['tenant', 'idempotency_key'], name='uq_auto_exec_tenant_idem'),
        ]
