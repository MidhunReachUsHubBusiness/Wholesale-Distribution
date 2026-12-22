from django.db import transaction
from django.db.models import Q
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services import next_document_number
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission

from .models import AutomationExecution, AutomationRule, DomainEvent
from .serializers import (
    AutomationExecutionSerializer,
    AutomationRuleSerializer,
    CreateAutomationRuleSerializer,
    DomainEventSerializer,
    RunScheduledAutomationSerializer,
    UpdateAutomationRuleSerializer,
)
from .services import (
    cancel_automation_execution,
    retry_automation_execution,
    run_scheduled_automations,
)


class AutomationRuleListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('automation.view',), 'POST': ('automation.manage_rules',)}
    pagination_class = None

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_rules_list',
        responses={200: AutomationRuleSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = AutomationRule.objects.filter(tenant=request.tenant)
        return Response(AutomationRuleSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_rules_create',
        request=CreateAutomationRuleSerializer,
        responses={201: AutomationRuleSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateAutomationRuleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        freq = data.get('schedule_frequency') or 'daily'
        cron_map = {'hourly': '0 * * * *', 'weekly': '0 9 * * 1', 'daily': '0 9 * * *'}
        conditions = {}
        if data.get('days_threshold') is not None:
            conditions['daysThreshold'] = data['days_threshold']
        if data.get('min_order_value') is not None:
            conditions['minOrderValue'] = float(data['min_order_value'])

        action_config = {}
        if data.get('target_role_name'):
            action_config['targetRoleName'] = data['target_role_name'].strip()
        if data.get('channel'):
            action_config['channel'] = data['channel'].strip()
        if data.get('template_code'):
            action_config['templateCode'] = data['template_code'].strip()
        if data.get('simulate_failure'):
            action_config['simulateFailure'] = True

        schedule_config = (
            {
                'frequency': freq,
                'cronExpression': cron_map.get(freq, '0 9 * * *'),
                'label': f'Celery Beat ({freq})',
            }
            if data['trigger_mode'] == AutomationRule.TriggerMode.SCHEDULED
            else {}
        )

        rule = AutomationRule.objects.create(
            tenant=request.tenant,
            rule_code=next_document_number(request.tenant, 'RUL'),
            name=data['name'].strip(),
            description=data.get('description', '').strip(),
            trigger_mode=data['trigger_mode'],
            trigger_type=data['trigger_type'].strip(),
            enabled=data.get('enabled', True),
            conditions=conditions,
            action_type=data['action_type'],
            action_config=action_config,
            schedule_config=schedule_config,
            max_retries=data.get('max_retries', 3),
            created_by_name=request.user.full_name or request.user.email,
        )
        return Response(AutomationRuleSerializer(rule).data, status=status.HTTP_201_CREATED)


class AutomationRuleDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.manage_rules',)

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_rules_partial_update',
        request=UpdateAutomationRuleSerializer,
        responses={200: AutomationRuleSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, rule_id: str) -> Response:
        rule = AutomationRule.objects.select_for_update().filter(id=rule_id, tenant=request.tenant).first()
        if rule is None:
            raise AppBaseException('Automation rule not found.', code='RULE_NOT_FOUND', status_code=404)

        serializer = UpdateAutomationRuleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'name' in data:
            rule.name = data['name'].strip()
        if 'description' in data:
            rule.description = data['description'].strip()
        if 'enabled' in data:
            rule.enabled = data['enabled']

        conds = dict(rule.conditions or {})
        if 'days_threshold' in data:
            conds['daysThreshold'] = data['days_threshold']
        if 'min_order_value' in data:
            conds['minOrderValue'] = float(data['min_order_value']) if data['min_order_value'] is not None else None
        rule.conditions = conds

        cfg = dict(rule.action_config or {})
        if 'target_role_name' in data:
            cfg['targetRoleName'] = data['target_role_name'].strip()
        if 'channel' in data:
            cfg['channel'] = data['channel'].strip()
        if 'simulate_failure' in data:
            cfg['simulateFailure'] = data['simulate_failure']
        rule.action_config = cfg

        rule.save()
        return Response(AutomationRuleSerializer(rule).data, status=status.HTTP_200_OK)


class AutomationRuleActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.manage_rules',)

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_rule_action',
        request=OpenApiTypes.OBJECT,
        responses={200: AutomationRuleSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, rule_id: str, action: str) -> Response:
        rule = AutomationRule.objects.select_for_update().filter(id=rule_id, tenant=request.tenant).first()
        if rule is None:
            raise AppBaseException('Automation rule not found.', code='RULE_NOT_FOUND', status_code=404)
        if action != 'toggle':
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        rule.enabled = not rule.enabled
        rule.save(update_fields=['enabled', 'updated_at'])
        return Response(AutomationRuleSerializer(rule).data, status=status.HTTP_200_OK)


class AutomationExecutionListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.view',)
    pagination_class = None

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_executions_list',
        parameters=[
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('triggerMode', str, required=False),
            OpenApiParameter('search', str, required=False),
        ],
        responses={200: AutomationExecutionSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = AutomationExecution.objects.filter(tenant=request.tenant).select_related('rule')
        st_f = (request.query_params.get('status') or 'all').strip()
        mode_f = (request.query_params.get('triggerMode') or 'all').strip()
        search = (request.query_params.get('search') or '').strip()

        if st_f and st_f != 'all':
            qs = qs.filter(status=st_f)
        if mode_f and mode_f != 'all':
            qs = qs.filter(trigger_mode=mode_f)
        if search:
            qs = qs.filter(
                Q(execution_number__icontains=search)
                | Q(rule__name__icontains=search)
                | Q(source_reference__icontains=search)
            )
        return Response(AutomationExecutionSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class AutomationExecutionActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.retry_execution',)

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_execution_action',
        request=OpenApiTypes.OBJECT,
        responses={200: AutomationExecutionSerializer},
    )
    def post(self, request: Request, tenant_id: str, execution_id: str, action: str) -> Response:
        actor_name = request.user.full_name or request.user.email
        if action == 'retry':
            exe = retry_automation_execution(request.tenant, execution_id, actor_name)
        elif action == 'cancel':
            exe = cancel_automation_execution(request.tenant, execution_id, actor_name)
        else:
            raise AppBaseException(f'Unsupported execution action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        return Response(AutomationExecutionSerializer(exe).data, status=status.HTTP_200_OK)


class DomainEventListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.view',)
    pagination_class = None

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_events_list',
        responses={200: DomainEventSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = DomainEvent.objects.filter(tenant=request.tenant)[:200]
        return Response(DomainEventSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class RunScheduledAutomationView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('automation.manage_rules',)

    @extend_schema(
        tags=['Automation'],
        operation_id='tenants_automation_schedules_run',
        request=RunScheduledAutomationSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = RunScheduledAutomationSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        eval_count, executions = run_scheduled_automations(
            tenant=request.tenant,
            actor_name=request.user.full_name or request.user.email,
            as_of_date=data.get('as_of_date'),
            rule_id=data.get('rule_id'),
        )
        return Response(
            {
                'evaluations_run': eval_count,
                'executions_created': len(executions),
                'executions': AutomationExecutionSerializer(executions, many=True).data,
            },
            status=status.HTTP_200_OK,
        )
