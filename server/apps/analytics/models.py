from django.conf import settings
from django.db import models

from shared.utilities.models import TimeStampedModel


class CustomReportExport(TimeStampedModel):
    class Format(models.TextChoices):
        CSV = 'csv', 'CSV'
        JSON = 'json', 'JSON'

    class Status(models.TextChoices):
        COMPLETED = 'completed', 'Completed'
        COMPLETED_MOCK = 'completed_mock', 'Completed (Mock Label)'
        REJECTED = 'rejected', 'Rejected'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='custom_report_exports')
    export_number = models.CharField(max_length=64)
    requested_by_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    requested_by_name = models.CharField(max_length=160)
    dataset = models.CharField(max_length=64)
    file_format = models.CharField(max_length=8, choices=Format.choices, default=Format.CSV)
    filters_summary = models.CharField(max_length=300, blank=True, default='')
    selected_columns = models.JSONField(default=list, blank=True)
    timezone_name = models.CharField(max_length=64, default='Asia/Kolkata')
    row_count = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.COMPLETED)
    stored_file = models.ForeignKey('core.StoredFile', on_delete=models.SET_NULL, null=True, blank=True)
    is_mock_export = models.BooleanField(default=False)

    class Meta:
        db_table = 'analytics_custom_report_export'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'export_number'], name='uq_ana_exp_tenant_num'),
        ]


class ScheduledReportDefinition(TimeStampedModel):
    class Frequency(models.TextChoices):
        DAILY = 'daily', 'Daily'
        WEEKLY = 'weekly', 'Weekly'
        MONTHLY = 'monthly', 'Monthly'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='scheduled_reports')
    schedule_number = models.CharField(max_length=64)
    name = models.CharField(max_length=180)
    dataset = models.CharField(max_length=64)
    columns = models.JSONField(default=list, blank=True)
    file_format = models.CharField(max_length=8, choices=CustomReportExport.Format.choices, default=CustomReportExport.Format.CSV)
    frequency = models.CharField(max_length=16, choices=Frequency.choices, default=Frequency.WEEKLY)
    timezone_name = models.CharField(max_length=64, default='Asia/Kolkata')
    recipients = models.JSONField(default=list, blank=True)
    enabled = models.BooleanField(default=True, db_index=True)
    is_mock_schedule = models.BooleanField(default=False)
    last_run_at = models.DateTimeField(null=True, blank=True)
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'analytics_scheduled_report'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'schedule_number'], name='uq_ana_sched_tenant_num'),
        ]
