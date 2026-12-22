from rest_framework import serializers

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = (
            'id',
            'tenant_id',
            'title',
            'description',
            'category',
            'read',
            'created_at',
            'action_url',
            'target_role_names',
            'source_event_type',
            'source_event_id',
        )
