from django.db import transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.serializers import UserSerializer
from apps.audit.models import PlatformAuditLog
from apps.audit.services import record_platform_audit
from apps.core.serializers import PlatformSettingsSerializer
from apps.core.services import get_or_create_platform_settings
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.serializers import BranchSerializer, TenantSerializer
from shared.exceptions import AppBaseException
from shared.permissions import IsPlatformSuperAdmin

from .models import PlatformIntegration, SubscriptionPlan, TenantSubscription
from .serializers import (
    PlatformBusinessStatusSerializer,
    PlatformIntegrationSerializer,
    SubscriptionPlanSerializer,
    TenantSubscriptionSerializer,
    UpdatePlanSerializer,
    UpdatePlatformIntegrationSerializer,
    UpdateTenantSubscriptionSerializer,
)
from .services import (
    ensure_default_integrations_seeded,
    ensure_default_plans_seeded,
    ensure_tenant_subscription,
)


class PlatformMetricsView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_metrics_retrieve',
        responses={
            200: inline_serializer(
                'PlatformMetricsResponse',
                fields={
                    'total_businesses': drf_serializers.IntegerField(),
                    'active_businesses': drf_serializers.IntegerField(),
                    'suspended_businesses': drf_serializers.IntegerField(),
                    'total_users': drf_serializers.IntegerField(),
                    'verified_users': drf_serializers.IntegerField(),
                    'pending_onboarding': drf_serializers.IntegerField(),
                    'total_automation_executions': drf_serializers.IntegerField(),
                    'total_domain_events': drf_serializers.IntegerField(),
                },
            )
        },
    )
    def get(self, request: Request) -> Response:
        from apps.automation.models import AutomationExecution, DomainEvent

        return Response(
            {
                'total_businesses': Tenant.objects.count(),
                'active_businesses': Tenant.objects.filter(status=Tenant.Status.ACTIVE).count(),
                'suspended_businesses': Tenant.objects.filter(status=Tenant.Status.SUSPENDED).count(),
                'total_users': User.objects.count(),
                'verified_users': User.objects.filter(email_verified=True).count(),
                'pending_onboarding': Tenant.objects.filter(status=Tenant.Status.PENDING_SETUP).count(),
                'total_automation_executions': AutomationExecution.objects.count(),
                'total_domain_events': DomainEvent.objects.count(),
            },
            status=status.HTTP_200_OK,
        )


class PlatformUsageMonitoringView(APIView):
    """Zero-PII operational tenant counts across modules for SaaS platform owners."""

    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_usage_list',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request) -> Response:
        from django.db.models import Count, Max
        from apps.automation.models import AutomationExecution, DomainEvent
        from apps.catalog.models import Product
        from apps.communications.models import CommunicationLog
        from apps.logistics.models import DeliveryTask
        from apps.purchasing.models import PurchaseOrder
        from apps.sales.models import SalesInvoice, SalesOrder
        from apps.tenancy.models import Branch
        from apps.warehouses.models import Warehouse

        emp_counts = dict(
            BusinessMembership.objects.filter(status=BusinessMembership.Status.ACTIVE)
            .values('tenant_id')
            .annotate(c=Count('id'))
            .values_list('tenant_id', 'c')
        )
        branch_counts = dict(Branch.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        wh_counts = dict(Warehouse.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        sku_counts = dict(
            Product.objects.filter(status=Product.Status.ACTIVE)
            .values('tenant_id')
            .annotate(c=Count('id'))
            .values_list('tenant_id', 'c')
        )
        so_counts = dict(SalesOrder.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        po_counts = dict(PurchaseOrder.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        inv_counts = dict(SalesInvoice.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        dlv_counts = dict(DeliveryTask.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        exe_counts = dict(AutomationExecution.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        comm_counts = dict(CommunicationLog.objects.values('tenant_id').annotate(c=Count('id')).values_list('tenant_id', 'c'))
        evt_stats = {
            r['tenant_id']: (r['c'], r['latest'])
            for r in DomainEvent.objects.values('tenant_id').annotate(c=Count('id'), latest=Max('occurred_at'))
        }

        rows = []
        for t in Tenant.objects.all().order_by('-created_at'):
            sub = ensure_tenant_subscription(t)
            ev_cnt, last_ev = evt_stats.get(t.id, (0, None))
            rows.append(
                {
                    'tenant_id': str(t.id),
                    'tenant_name': t.name,
                    'plan_name': sub.plan.name,
                    'status': t.status,
                    'currency': t.currency or 'INR',
                    'timezone': t.timezone or 'Asia/Kolkata',
                    'employee_count': emp_counts.get(t.id, 0),
                    'branch_count': branch_counts.get(t.id, 0),
                    'warehouse_count': wh_counts.get(t.id, 0),
                    'sku_count': sku_counts.get(t.id, 0),
                    'sales_order_count': so_counts.get(t.id, 0),
                    'purchase_order_count': po_counts.get(t.id, 0),
                    'invoice_count': inv_counts.get(t.id, 0),
                    'delivery_task_count': dlv_counts.get(t.id, 0),
                    'automation_execution_count': exe_counts.get(t.id, 0),
                    'communication_log_count': comm_counts.get(t.id, 0),
                    'domain_event_count': ev_cnt,
                    'last_activity_at': last_ev.isoformat() if last_ev else t.created_at.isoformat(),
                }
            )
        return Response(rows, status=status.HTTP_200_OK)


class PlatformBusinessListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_businesses_list',
        responses={
            200: inline_serializer(
                'PlatformTenantSummary',
                many=True,
                fields={
                    'id': drf_serializers.UUIDField(),
                    'name': drf_serializers.CharField(),
                    'category': drf_serializers.CharField(),
                    'owner_name': drf_serializers.CharField(),
                    'owner_email': drf_serializers.EmailField(),
                    'plan_name': drf_serializers.CharField(),
                    'status': drf_serializers.CharField(),
                    'employee_count': drf_serializers.IntegerField(),
                    'branch_count': drf_serializers.IntegerField(),
                    'country': drf_serializers.CharField(),
                    'created_at': drf_serializers.DateTimeField(),
                },
            )
        },
    )
    def get(self, request: Request) -> Response:
        tenants = Tenant.objects.select_related('owner').all().order_by('-created_at')
        payload = [
            {
                'id': t.id,
                'name': t.name,
                'category': t.category,
                'owner_name': t.owner.full_name,
                'owner_email': t.owner.email,
                'plan_name': t.plan_name,
                'status': t.status,
                'employee_count': t.memberships.filter(status=BusinessMembership.Status.ACTIVE).count(),
                'branch_count': t.branches.count(),
                'country': t.country,
                'created_at': t.created_at,
            }
            for t in tenants
        ]
        return Response(payload, status=status.HTTP_200_OK)


class PlatformBusinessDetailView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_businesses_retrieve',
        responses={
            200: inline_serializer(
                'PlatformBusinessDetailResponse',
                fields={
                    'tenant': TenantSerializer(),
                    'owner': UserSerializer(allow_null=True),
                    'branches': BranchSerializer(many=True),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        tenant = Tenant.objects.select_related('owner').filter(id=tenant_id).first()
        if tenant is None:
            raise AppBaseException('Business workspace not found.', code='TENANT_NOT_FOUND', status_code=404)
        branches = tenant.branches.all().order_by('-is_primary', 'name')
        return Response(
            {
                'tenant': TenantSerializer(tenant).data,
                'owner': UserSerializer(tenant.owner).data if tenant.owner else None,
                'branches': BranchSerializer(branches, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class PlatformBusinessStatusView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_businesses_status_update',
        request=PlatformBusinessStatusSerializer,
        responses={200: TenantSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str) -> Response:
        tenant = Tenant.objects.select_for_update().filter(id=tenant_id).first()
        if tenant is None:
            raise AppBaseException('Business workspace not found.', code='TENANT_NOT_FOUND', status_code=404)

        serializer = PlatformBusinessStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        prev_status = tenant.status
        new_status = serializer.validated_data['status']
        tenant.status = new_status
        tenant.save(update_fields=['status', 'updated_at'])

        sub = ensure_tenant_subscription(tenant)
        if new_status == Tenant.Status.SUSPENDED:
            sub.billing_status = TenantSubscription.BillingStatus.SUSPENDED
        elif sub.billing_status == TenantSubscription.BillingStatus.SUSPENDED:
            sub.billing_status = TenantSubscription.BillingStatus.ACTIVE_MOCK
        sub.save(update_fields=['billing_status', 'updated_at'])

        record_platform_audit(
            event_type='tenant.status_changed',
            actor_user=request.user,
            target_tenant=tenant,
            summary=f'Changed workspace "{tenant.name}" status from {prev_status} to {new_status}.',
            status=PlatformAuditLog.Status.WARNING if new_status == Tenant.Status.SUSPENDED else PlatformAuditLog.Status.SUCCESS,
            metadata={'previousStatus': prev_status, 'newStatus': new_status},
        )
        return Response(TenantSerializer(tenant).data, status=status.HTTP_200_OK)


class PlatformUserListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_users_list',
        responses={
            200: inline_serializer(
                'PlatformUserSummary',
                many=True,
                fields={
                    'id': drf_serializers.UUIDField(),
                    'full_name': drf_serializers.CharField(),
                    'email': drf_serializers.EmailField(),
                    'phone': drf_serializers.CharField(),
                    'is_platform_admin': drf_serializers.BooleanField(),
                    'email_verified': drf_serializers.BooleanField(),
                    'status': drf_serializers.CharField(),
                    'business_count': drf_serializers.IntegerField(),
                    'created_at': drf_serializers.DateTimeField(),
                    'last_login_at': drf_serializers.DateTimeField(allow_null=True),
                },
            )
        },
    )
    def get(self, request: Request) -> Response:
        users = User.objects.all().order_by('-created_at')
        payload = [
            {
                'id': u.id,
                'full_name': u.full_name,
                'email': u.email,
                'phone': u.phone,
                'is_platform_admin': u.is_platform_admin,
                'email_verified': u.email_verified,
                'status': u.status,
                'business_count': BusinessMembership.objects.filter(
                    user=u,
                    status=BusinessMembership.Status.ACTIVE,
                ).count(),
                'created_at': u.created_at,
                'last_login_at': u.last_login_at,
            }
            for u in users
        ]
        return Response(payload, status=status.HTTP_200_OK)


class PlatformSubscriptionPlanListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_plans_list',
        responses={200: SubscriptionPlanSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        plans = ensure_default_plans_seeded()
        return Response(SubscriptionPlanSerializer(plans, many=True).data, status=status.HTTP_200_OK)


class PlatformSubscriptionLegacyListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_subscriptions_list',
        responses={200: SubscriptionPlanSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        plans = ensure_default_plans_seeded()
        return Response(SubscriptionPlanSerializer(plans, many=True).data, status=status.HTTP_200_OK)


class PlatformSubscriptionPlanDetailView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_plans_partial_update',
        request=UpdatePlanSerializer,
        responses={200: SubscriptionPlanSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, plan_id: str) -> Response:
        ensure_default_plans_seeded()
        plan = SubscriptionPlan.objects.filter(id=plan_id).first() or SubscriptionPlan.objects.filter(code=plan_id).first()
        if plan is None:
            raise AppBaseException('Subscription plan not found.', code='PLAN_NOT_FOUND', status_code=404)
        serializer = UpdatePlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, val in serializer.validated_data.items():
            setattr(plan, field, val)
        if 'max_employees_limit' in serializer.validated_data:
            plan.max_employees = f'Up to {plan.max_employees_limit} employees' if plan.max_employees_limit < 999 else 'Unlimited employees (999)'
        if 'max_branches_limit' in serializer.validated_data:
            plan.max_branches = '1 branch' if plan.max_branches_limit == 1 else (f'Up to {plan.max_branches_limit} branches' if plan.max_branches_limit < 100 else 'Unlimited branches (100)')
        plan.save()
        record_platform_audit(
            event_type='plan.updated',
            actor_user=request.user,
            summary=f'Updated subscription plan "{plan.name}".',
            metadata={'planName': plan.name},
        )
        return Response(SubscriptionPlanSerializer(plan).data, status=status.HTTP_200_OK)


class PlatformTenantSubscriptionListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_tenant_subscriptions_list',
        responses={200: TenantSubscriptionSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        subs = [ensure_tenant_subscription(t) for t in Tenant.objects.all().order_by('-created_at')]
        return Response(TenantSubscriptionSerializer(subs, many=True).data, status=status.HTTP_200_OK)


class PlatformTenantSubscriptionDetailView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_tenant_subscriptions_partial_update',
        request=UpdateTenantSubscriptionSerializer,
        responses={200: TenantSubscriptionSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str) -> Response:
        tenant = Tenant.objects.select_for_update().filter(id=tenant_id).first()
        if tenant is None:
            raise AppBaseException('Business workspace not found.', code='TENANT_NOT_FOUND', status_code=404)
        sub = ensure_tenant_subscription(tenant)
        serializer = UpdateTenantSubscriptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'plan_name' in data:
            plan = SubscriptionPlan.objects.filter(name=data['plan_name']).first()
            if plan is None:
                raise AppBaseException('Target subscription plan not found.', code='PLAN_NOT_FOUND', status_code=404)
            sub.plan = plan
            sub.seat_limit = plan.max_employees_limit
            sub.branch_limit = plan.max_branches_limit
            tenant.plan_name = plan.name
            tenant.save(update_fields=['plan_name', 'updated_at'])
        if 'billing_status' in data:
            sub.billing_status = data['billing_status']
        if 'billing_cycle' in data:
            sub.billing_cycle = data['billing_cycle']
        sub.save()

        record_platform_audit(
            event_type='subscription.updated',
            actor_user=request.user,
            target_tenant=tenant,
            summary=f'Updated subscription for "{tenant.name}" to {sub.plan.name} ({sub.billing_status}).',
        )
        return Response(TenantSubscriptionSerializer(sub).data, status=status.HTTP_200_OK)


class PlatformIntegrationListView(APIView):
    permission_classes = [IsPlatformSuperAdmin]
    pagination_class = None

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_integrations_list',
        responses={200: PlatformIntegrationSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        items = ensure_default_integrations_seeded()
        return Response(PlatformIntegrationSerializer(items, many=True).data, status=status.HTTP_200_OK)


class PlatformIntegrationDetailView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_integrations_partial_update',
        request=UpdatePlatformIntegrationSerializer,
        responses={200: PlatformIntegrationSerializer},
    )
    def patch(self, request: Request, key: str) -> Response:
        ensure_default_integrations_seeded()
        item = PlatformIntegration.objects.filter(key=key).first()
        if item is None:
            raise AppBaseException('Platform integration not found.', code='INTEGRATION_NOT_FOUND', status_code=404)
        serializer = UpdatePlatformIntegrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item.status = serializer.validated_data['status']
        item.last_checked_at = timezone.now()
        item.save(update_fields=['status', 'last_checked_at', 'updated_at'])

        record_platform_audit(
            event_type='integration.status_changed',
            actor_user=request.user,
            summary=f'Updated integration "{item.name}" status to {item.status}.',
        )
        return Response(PlatformIntegrationSerializer(item).data, status=status.HTTP_200_OK)


class PlatformSettingsView(APIView):
    permission_classes = [IsPlatformSuperAdmin]

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_settings_retrieve',
        responses={200: PlatformSettingsSerializer},
    )
    def get(self, request: Request) -> Response:
        settings_obj = get_or_create_platform_settings()
        return Response(PlatformSettingsSerializer(settings_obj).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Platform Admin'],
        operation_id='platform_settings_partial_update',
        request=PlatformSettingsSerializer,
        responses={200: PlatformSettingsSerializer},
    )
    def patch(self, request: Request) -> Response:
        settings_obj = get_or_create_platform_settings()
        serializer = PlatformSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        record_platform_audit(
            event_type='platform.settings_updated',
            actor_user=request.user,
            summary=(
                f'Updated global SaaS settings (Maintenance mode: '
                f'{"ON" if settings_obj.maintenance_mode else "OFF"}).'
            ),
            status=PlatformAuditLog.Status.WARNING if settings_obj.maintenance_mode else PlatformAuditLog.Status.SUCCESS,
        )
        return Response(PlatformSettingsSerializer(settings_obj).data, status=status.HTTP_200_OK)
