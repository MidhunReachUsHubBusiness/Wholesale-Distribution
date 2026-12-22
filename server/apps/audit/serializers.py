from rest_framework import serializers

from .models import PlatformAuditLog


class PlatformAuditLogSerializer(serializers.ModelSerializer):
    actor_user_id = serializers.UUIDField(source='actor_user.id', read_only=True, allow_null=True)

    class Meta:
        model = PlatformAuditLog
        fields = (
            'id',
            'event_type',
            'actor_user_id',
            'actor_email',
            'actor_name',
            'target_tenant_id',
            'target_tenant_name',
            'summary',
            'status',
            'occurred_at',
        )
