from rest_framework import serializers

from shared.storage.constants import STORAGE_CATEGORIES

from .models import PlatformSetting, StoredFile


class PlatformSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformSetting
        fields = (
            'platform_name',
            'support_email',
            'default_trial_days',
            'allow_self_registration',
            'require_email_verification',
            'maintenance_mode',
            'session_timeout_minutes',
        )


class StoredFileSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = StoredFile
        fields = (
            'id',
            'tenant_id',
            'original_filename',
            'stored_filename',
            'storage_bucket',
            'storage_path',
            'content_type',
            'file_size',
            'checksum_sha256',
            'category',
            'visibility',
            'upload_status',
            'associated_model',
            'associated_object_id',
            'created_at',
            'url',
        )

    def get_url(self, obj: StoredFile) -> str | None:
        return self.context.get('access_url')


class UploadFileSerializer(serializers.Serializer):
    file = serializers.FileField()
    category = serializers.ChoiceField(choices=[(k, k) for k in sorted(STORAGE_CATEGORIES.keys())])
    visibility = serializers.ChoiceField(
        choices=[('private', 'Private'), ('public', 'Public')],
        required=False,
    )
    associated_model = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    associated_object_id = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')


class SignedUploadRequestSerializer(serializers.Serializer):
    category = serializers.ChoiceField(choices=[(k, k) for k in sorted(STORAGE_CATEGORIES.keys())])
    filename = serializers.CharField(max_length=255)
    content_type = serializers.CharField(max_length=128)
    file_size = serializers.IntegerField(min_value=1)
    visibility = serializers.ChoiceField(
        choices=[('private', 'Private'), ('public', 'Public')],
        required=False,
    )
    associated_model = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    associated_object_id = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
