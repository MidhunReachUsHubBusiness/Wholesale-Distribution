from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from shared.permissions import IsPlatformSuperAdmin

from .models import PlatformAuditLog
from .serializers import PlatformAuditLogSerializer


class PlatformAuditLogListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_audit_logs_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('status', str, required=False),
        ],
        responses={200: PlatformAuditLogSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        qs = PlatformAuditLog.objects.all().order_by('-occurred_at')
        search = (request.query_params.get('search') or '').strip()
        log_status = (request.query_params.get('status') or '').strip()
        if search:
            qs = qs.filter(
                Q(event_type__icontains=search)
                | Q(actor_email__icontains=search)
                | Q(target_tenant_name__icontains=search)
                | Q(summary__icontains=search)
            )
        if log_status and log_status != 'all':
            qs = qs.filter(status=log_status)
        return Response(PlatformAuditLogSerializer(qs[:250], many=True).data, status=status.HTTP_200_OK)
