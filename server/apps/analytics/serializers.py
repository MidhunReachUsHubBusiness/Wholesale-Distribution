from rest_framework import serializers

from apps.core.services import resolve_accessible_file_url

from .models import CustomReportExport, ScheduledReportDefinition


class CustomReportRunInputSerializer(serializers.Serializer):
    dataset = serializers.CharField(max_length=64)
    columns = serializers.ListField(child=serializers.CharField(max_length=64), required=False, default=list)
    date_from = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    date_to = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    status = serializers.CharField(max_length=40, required=False, allow_blank=True, default='all')
    search = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')


class ExportReportInputSerializer(CustomReportRunInputSerializer):
    format = serializers.ChoiceField(choices=CustomReportExport.Format.choices, default='csv')


class CustomReportExportSerializer(serializers.ModelSerializer):
    format = serializers.CharField(source='file_format', read_only=True)
    timezone = serializers.CharField(source='timezone_name', read_only=True)
    stored_file_id = serializers.UUIDField(read_only=True)
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = CustomReportExport
        fields = (
            'id',
            'tenant_id',
            'export_number',
            'requested_by_user_id',
            'requested_by_name',
            'dataset',
            'format',
            'filters_summary',
            'selected_columns',
            'timezone',
            'row_count',
            'status',
            'stored_file_id',
            'download_url',
            'is_mock_export',
            'created_at',
        )

    def get_download_url(self, obj: CustomReportExport) -> str | None:
        if not obj.stored_file:
            return None
        if 'download_url_override' in self.context:
            return self.context['download_url_override']
        return resolve_accessible_file_url(obj.stored_file)


class CreateScheduledReportSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=180)
    dataset = serializers.CharField(max_length=64)
    columns = serializers.ListField(child=serializers.CharField(max_length=64), required=False, default=list)
    format = serializers.ChoiceField(choices=CustomReportExport.Format.choices, default='csv')
    frequency = serializers.ChoiceField(choices=ScheduledReportDefinition.Frequency.choices, default='weekly')
    recipients = serializers.ListField(child=serializers.EmailField(), min_length=1)


class ScheduledReportDefinitionSerializer(serializers.ModelSerializer):
    format = serializers.CharField(source='file_format', read_only=True)
    timezone = serializers.CharField(source='timezone_name', read_only=True)

    class Meta:
        model = ScheduledReportDefinition
        fields = (
            'id',
            'tenant_id',
            'schedule_number',
            'name',
            'dataset',
            'columns',
            'format',
            'frequency',
            'timezone',
            'recipients',
            'enabled',
            'is_mock_schedule',
            'last_run_at',
            'created_by_name',
            'created_at',
        )
