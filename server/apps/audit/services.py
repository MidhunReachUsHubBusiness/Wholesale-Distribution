from .models import PlatformAuditLog


def record_platform_audit(
    *,
    event_type: str,
    actor_user=None,
    target_tenant=None,
    summary: str,
    status: str = PlatformAuditLog.Status.SUCCESS,
    metadata: dict | None = None,
) -> PlatformAuditLog:
    return PlatformAuditLog.objects.create(
        event_type=event_type,
        actor_user=actor_user if getattr(actor_user, 'is_authenticated', False) else None,
        actor_email=getattr(actor_user, 'email', '') or '',
        actor_name=getattr(actor_user, 'full_name', '') or '',
        target_tenant_id=getattr(target_tenant, 'id', None),
        target_tenant_name=getattr(target_tenant, 'name', '') or '',
        summary=summary,
        status=status,
        metadata=metadata or {},
    )
