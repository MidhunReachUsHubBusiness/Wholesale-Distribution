from rest_framework import serializers

from .models import (
    CommunicationChannelConfig,
    CommunicationLog,
    CustomerFollowUpTask,
    RecipientConsent,
)


class CommunicationChannelConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = CommunicationChannelConfig
        fields = (
            'id',
            'tenant_id',
            'channel',
            'display_provider_name',
            'is_mock_provider',
            'provider_mode',
            'enabled',
            'sender_identifier',
            'business_account_label',
            'supported_templates',
            'updated_at',
        )


class UpdateProviderConfigSerializer(serializers.Serializer):
    enabled = serializers.BooleanField(required=False)
    sender_identifier = serializers.CharField(max_length=160, required=False, allow_blank=False)
    business_account_label = serializers.CharField(max_length=160, required=False, allow_blank=True)


class RecipientConsentSerializer(serializers.ModelSerializer):
    class Meta:
        model = RecipientConsent
        fields = (
            'id',
            'tenant_id',
            'recipient_type',
            'recipient_id',
            'recipient_name',
            'contact_summary',
            'email_opt_in',
            'sms_opt_in',
            'whatsapp_opt_in',
            'updated_at',
        )


class UpdateConsentSerializer(serializers.Serializer):
    recipient_type = serializers.ChoiceField(choices=RecipientConsent.RecipientType.choices)
    recipient_id = serializers.UUIDField()
    email_opt_in = serializers.BooleanField(required=False)
    sms_opt_in = serializers.BooleanField(required=False)
    whatsapp_opt_in = serializers.BooleanField(required=False)


class CommunicationLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = CommunicationLog
        fields = (
            'id',
            'tenant_id',
            'message_number',
            'recipient_type',
            'recipient_id',
            'recipient_name',
            'recipient_contact',
            'channel',
            'delivery_status',
            'is_mock_delivery',
            'provider_label',
            'template_code',
            'subject',
            'body_preview',
            'source_event_type',
            'source_entity_id',
            'source_document_number',
            'automation_execution_id',
            'failure_reason',
            'created_by_name',
            'created_at',
            'updated_at',
        )


class SendCommunicationSerializer(serializers.Serializer):
    recipient_type = serializers.ChoiceField(choices=RecipientConsent.RecipientType.choices)
    recipient_id = serializers.UUIDField()
    channel = serializers.ChoiceField(choices=CommunicationChannelConfig.Channel.choices)
    template_code = serializers.CharField(max_length=80)
    subject = serializers.CharField(max_length=255)
    message_body = serializers.CharField()
    source_entity_id = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    source_document_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')


class CustomerFollowUpTaskSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)

    class Meta:
        model = CustomerFollowUpTask
        fields = (
            'id',
            'tenant_id',
            'task_number',
            'customer_id',
            'customer_name',
            'assigned_employee_id',
            'assigned_employee_name',
            'reason',
            'last_order_date',
            'inactivity_days',
            'status',
            'created_by_automation_rule_id',
            'notes',
            'created_at',
            'updated_at',
        )
