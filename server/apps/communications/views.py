from django.db import transaction
from django.db.models import Q
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services import check_or_store_idempotency, extract_idempotency_key
from apps.customers.models import Customer
from apps.suppliers.models import Supplier
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission

from .models import (
    CommunicationChannelConfig,
    CommunicationLog,
    CustomerFollowUpTask,
    RecipientConsent,
)
from .serializers import (
    CommunicationChannelConfigSerializer,
    CommunicationLogSerializer,
    CustomerFollowUpTaskSerializer,
    RecipientConsentSerializer,
    SendCommunicationSerializer,
    UpdateConsentSerializer,
    UpdateProviderConfigSerializer,
)
from .services import dispatch_external_mock_communication, ensure_default_channel_configs


class CommunicationHistoryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.view',)
    pagination_class = None

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_history_list',
        parameters=[
            OpenApiParameter('channel', str, required=False),
            OpenApiParameter('recipientType', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('search', str, required=False),
        ],
        responses={200: CommunicationLogSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = CommunicationLog.objects.filter(tenant=request.tenant)
        channel = (request.query_params.get('channel') or 'all').strip()
        recipient_type = (request.query_params.get('recipientType') or 'all').strip()
        status_filter = (request.query_params.get('status') or 'all').strip()
        search = (request.query_params.get('search') or '').strip()

        if channel and channel != 'all':
            qs = qs.filter(channel=channel)
        if recipient_type and recipient_type != 'all':
            qs = qs.filter(recipient_type=recipient_type)
        if status_filter and status_filter != 'all':
            qs = qs.filter(delivery_status=status_filter)
        if search:
            qs = qs.filter(
                Q(message_number__icontains=search)
                | Q(recipient_name__icontains=search)
                | Q(subject__icontains=search)
                | Q(source_document_number__icontains=search)
            )
        return Response(CommunicationLogSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class SendCommunicationView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.send',)

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_send_create',
        request=SendCommunicationSerializer,
        responses={201: CommunicationLogSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = SendCommunicationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            entry = dispatch_external_mock_communication(
                tenant=request.tenant,
                recipient_type=data['recipient_type'],
                recipient_id=data['recipient_id'],
                channel=data['channel'],
                template_code=data['template_code'],
                subject=data['subject'],
                message_body=data['message_body'],
                source_event_type='manual_message',
                source_entity_id=data.get('source_entity_id', ''),
                source_document_number=data.get('source_document_number', ''),
                actor_name=request.user.full_name or request.user.email,
            )
            return status.HTTP_201_CREATED, CommunicationLogSerializer(entry).data

        st_code, payload = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint='communications_send',
            key=idem_key,
            fn=_execute,
        )
        return Response(payload, status=st_code)


class CommunicationProviderListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.view',)
    pagination_class = None

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_providers_list',
        responses={200: CommunicationChannelConfigSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        ensure_default_channel_configs(request.tenant)
        qs = CommunicationChannelConfig.objects.filter(tenant=request.tenant).order_by('channel')
        return Response(CommunicationChannelConfigSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class CommunicationProviderDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.manage_providers',)

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_provider_partial_update',
        request=UpdateProviderConfigSerializer,
        responses={200: CommunicationChannelConfigSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, channel: str) -> Response:
        ensure_default_channel_configs(request.tenant)
        prov = CommunicationChannelConfig.objects.select_for_update().filter(
            tenant=request.tenant, channel=channel
        ).first()
        if prov is None:
            raise AppBaseException('Communication channel config not found.', code='PROVIDER_NOT_FOUND', status_code=404)

        serializer = UpdateProviderConfigSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'enabled' in data:
            prov.enabled = data['enabled']
        if 'sender_identifier' in data:
            prov.sender_identifier = data['sender_identifier'].strip()
        if 'business_account_label' in data:
            prov.business_account_label = data['business_account_label'].strip()
        prov.save()
        return Response(CommunicationChannelConfigSerializer(prov).data, status=status.HTTP_200_OK)


class RecipientConsentView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('communications.view',), 'PATCH': ('communications.manage_providers',)}
    pagination_class = None

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_consents_list',
        responses={200: RecipientConsentSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = RecipientConsent.objects.filter(tenant=request.tenant)
        return Response(RecipientConsentSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_consents_partial_update',
        request=UpdateConsentSerializer,
        responses={200: RecipientConsentSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str) -> Response:
        serializer = UpdateConsentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if data['recipient_type'] == 'customer':
            party = Customer.objects.filter(id=data['recipient_id'], tenant=request.tenant).first()
        else:
            party = Supplier.objects.filter(id=data['recipient_id'], tenant=request.tenant).first()
        if party is None:
            raise AppBaseException('Recipient does not belong to the active business.', code='RECIPIENT_NOT_FOUND', status_code=404)

        rec, _ = RecipientConsent.objects.select_for_update().get_or_create(
            tenant=request.tenant,
            recipient_type=data['recipient_type'],
            recipient_id=party.id,
            defaults={
                'recipient_name': party.name,
                'contact_summary': f'{party.phone} • {party.email}',
                'email_opt_in': True,
                'sms_opt_in': True,
                'whatsapp_opt_in': True,
            },
        )
        if 'email_opt_in' in data:
            rec.email_opt_in = data['email_opt_in']
        if 'sms_opt_in' in data:
            rec.sms_opt_in = data['sms_opt_in']
        if 'whatsapp_opt_in' in data:
            rec.whatsapp_opt_in = data['whatsapp_opt_in']
        rec.recipient_name = party.name
        rec.contact_summary = f'{party.phone} • {party.email}'
        rec.save()
        return Response(RecipientConsentSerializer(rec).data, status=status.HTTP_200_OK)


class CustomerFollowUpListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.view',)
    pagination_class = None

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_follow_ups_list',
        responses={200: CustomerFollowUpTaskSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = CustomerFollowUpTask.objects.filter(tenant=request.tenant).select_related('customer')
        return Response(CustomerFollowUpTaskSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class CustomerFollowUpActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('communications.send',)

    @extend_schema(
        tags=['Communications'],
        operation_id='tenants_communications_follow_up_action',
        request=OpenApiTypes.OBJECT,
        responses={200: CustomerFollowUpTaskSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, task_id: str, action: str) -> Response:
        task = CustomerFollowUpTask.objects.select_for_update().filter(id=task_id, tenant=request.tenant).first()
        if task is None:
            raise AppBaseException('Follow-up task not found.', code='TASK_NOT_FOUND', status_code=404)
        if action not in ('complete', 'dismiss'):
            raise AppBaseException(f'Unsupported follow-up action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        task.status = (
            CustomerFollowUpTask.Status.COMPLETED
            if action == 'complete'
            else CustomerFollowUpTask.Status.DISMISSED
        )
        task.save(update_fields=['status', 'updated_at'])
        return Response(CustomerFollowUpTaskSerializer(task).data, status=status.HTTP_200_OK)
