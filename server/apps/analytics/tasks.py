from celery import shared_task
from django.utils import timezone

from apps.accounts.models import User

from .models import ScheduledReportDefinition
from .services import export_report_to_storage


@shared_task(name='apps.analytics.run_scheduled_reports_periodic')
def run_scheduled_reports_periodic() -> dict:
    executed = 0
    for sch in ScheduledReportDefinition.objects.filter(enabled=True).select_related('tenant__created_by'):
        actor = sch.tenant.created_by or User.objects.filter(is_superuser=True).first()
        if actor is None:
            continue
        export_report_to_storage(
            tenant=sch.tenant,
            user=actor,
            tenant_permissions=set(),
            is_owner=True,
            dataset=sch.dataset,
            columns=sch.columns or [],
            file_format=sch.file_format,
            actor_label=f'Celery Schedule ({sch.schedule_number})',
        )
        sch.last_run_at = timezone.now()
        sch.save(update_fields=['last_run_at', 'updated_at'])
        executed += 1
    return {'scheduledExportsRun': executed}
