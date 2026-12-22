from rest_framework import serializers

from .models import AutomationExecution, AutomationRule, DomainEvent


class AutomationRuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = AutomationRule
        fields = (
            'id',
            'tenant_id',
            'rule_code',
            'name',
            'description',
            'trigger_mode',
            'trigger_type',
            'enabled',
            'conditions',
            'action_type',
            'action_config',
            'schedule_config',
            'max_retries',
            'execution_count',
            'last_triggered_at',
            'created_by_name',
            'created_at',
            'updated_at',
        )


class CreateAutomationRuleSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=180)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    trigger_mode = serializers.ChoiceField(choices=AutomationRule.TriggerMode.choices)
    trigger_type = serializers.CharField(max_length=64)
    enabled = serializers.BooleanField(default=True)
    days_threshold = serializers.IntegerField(min_value=0, max_value=365, required=False, allow_null=True)
    min_order_value = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=0, required=False, allow_null=True)
    action_type = serializers.ChoiceField(choices=AutomationRule.ActionType.choices)
    target_role_name = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    channel = serializers.CharField(max_length=24, required=False, allow_blank=True, default='')
    template_code = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    max_retries = serializers.IntegerField(min_value=0, max_value=10, default=3)
    schedule_frequency = serializers.ChoiceField(
        choices=[('hourly', 'Hourly'), ('daily', 'Daily'), ('weekly', 'Weekly')],
        required=False,
        default='daily',
    )
    simulate_failure = serializers.BooleanField(required=False, default=False)


class UpdateAutomationRuleSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=180, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    enabled = serializers.BooleanField(required=False)
    days_threshold = serializers.IntegerField(min_value=0, max_value=365, required=False, allow_null=True)
    min_order_value = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=0, required=False, allow_null=True)
    target_role_name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    channel = serializers.CharField(max_length=24, required=False, allow_blank=True)
    simulate_failure = serializers.BooleanField(required=False)


class AutomationExecutionSerializer(serializers.ModelSerializer):
    rule_name = serializers.CharField(source='rule.name', read_only=True)

    class Meta:
        model = AutomationExecution
        fields = (
            'id',
            'tenant_id',
            'execution_number',
            'rule_id',
            'rule_name',
            'trigger_mode',
            'trigger_type',
            'event_id',
            'correlation_id',
            'idempotency_key',
            'source_entity_type',
            'source_entity_id',
            'source_reference',
            'status',
            'attempt_count',
            'max_retries',
            'next_retry_at',
            'failure_reason',
            'outcome_summary',
            'generated_action_refs',
            'completed_at',
            'cancelled_at',
            'cancelled_by_name',
            'created_at',
        )


class DomainEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = DomainEvent
        fields = (
            'id',
            'event_key',
            'tenant_id',
            'event_type',
            'entity_type',
            'entity_id',
            'entity_number',
            'actor_user_id',
            'actor_name',
            'correlation_id',
            'causation_event_id',
            'occurred_at',
            'payload',
        )


class RunScheduledAutomationSerializer(serializers.Serializer):
    as_of_date = serializers.DateField(required=False, allow_null=True)
    rule_id = serializers.UUIDField(required=False, allow_null=True)
