from celery import shared_task

from apps.tenancy.models import Tenant

from .services import run_scheduled_automations


@shared_task(name='apps.automation.run_scheduled_automations_periodic')
def run_scheduled_automations_periodic() -> dict:
    total_evals = 0
    total_execs = 0
    for tenant in Tenant.objects.filter(status=Tenant.Status.ACTIVE):
        evals, execs = run_scheduled_automations(
            tenant=tenant,
            actor_name='Celery Beat Scheduler',
        )
        total_evals += evals
        total_execs += len(execs)
    return {'evaluationsRun': total_evals, 'executionsCreated': total_execs}
