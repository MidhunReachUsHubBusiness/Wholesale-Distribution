from typing import Iterable

from django.db.models import QuerySet

from .models import Notification


def create_tenant_notification(
    *,
    tenant,
    title: str,
    description: str,
    category: str = Notification.Category.SYSTEM,
    action_url: str = '',
    target_user=None,
    target_role_names: Iterable[str] | None = None,
    source_event_type: str = '',
    source_event_id: str = '',
) -> Notification:
    return Notification.objects.create(
        tenant=tenant,
        target_user=target_user,
        title=title[:200],
        description=description,
        category=category,
        action_url=action_url[:300],
        target_role_names=list(target_role_names or []),
        source_event_type=source_event_type[:100],
        source_event_id=str(source_event_id)[:100],
    )


def get_notifications_for_membership(membership) -> QuerySet[Notification]:
    """
    Filter tenant notifications visible to the caller based on user/role targeting.
    Business Owners receive all tenant notifications without role restriction.
    """
    qs = Notification.objects.filter(tenant=membership.tenant).order_by('-created_at')
    if membership.is_owner:
        return qs

    visible_ids = []
    role_name = membership.role.name if membership.role else ''
    for notif in qs:
        if notif.target_user_id and notif.target_user_id != membership.user_id:
            continue
        if notif.target_role_names and role_name not in notif.target_role_names:
            continue
        visible_ids.append(notif.id)
    return Notification.objects.filter(id__in=visible_ids).order_by('-created_at')
