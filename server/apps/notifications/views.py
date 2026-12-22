from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from shared.exceptions import AppBaseException
from shared.permissions import HasActiveTenantMembership

from .models import Notification
from .serializers import NotificationSerializer
from .services import get_notifications_for_membership


class TenantNotificationListView(APIView):
    permission_classes = [HasActiveTenantMembership]
    pagination_class = None

    @extend_schema(
        tags=['Notifications'],
        operation_id='tenants_notifications_list',
        responses={200: NotificationSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        notifications = get_notifications_for_membership(request.membership)[:100]
        return Response(NotificationSerializer(notifications, many=True).data, status=status.HTTP_200_OK)


class TenantNotificationReadView(APIView):
    permission_classes = [HasActiveTenantMembership]

    @extend_schema(
        tags=['Notifications'],
        operation_id='tenants_notifications_mark_read',
        request=None,
        responses={
            200: inline_serializer(
                'NotificationReadResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    def post(self, request: Request, tenant_id: str, notification_id: str) -> Response:
        notif = Notification.objects.filter(id=notification_id, tenant=request.tenant).first()
        if notif is None:
            raise AppBaseException('Notification not found.', code='NOTIFICATION_NOT_FOUND', status_code=404)
        if not notif.read:
            notif.read = True
            notif.save(update_fields=['read', 'updated_at'])
        return Response({'success': True}, status=status.HTTP_200_OK)
