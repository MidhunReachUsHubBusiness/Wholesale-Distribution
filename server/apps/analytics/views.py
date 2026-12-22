from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services import next_document_number
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission

from .models import CustomReportExport, ScheduledReportDefinition
from .serializers import (
    CreateScheduledReportSerializer,
    CustomReportExportSerializer,
    CustomReportRunInputSerializer,
    ExportReportInputSerializer,
    ScheduledReportDefinitionSerializer,
)
from .services import (
    CUSTOM_REPORT_DATASETS,
    MAX_CUSTOM_REPORT_ROWS,
    build_demand_forecast,
    build_executive_analytics,
    build_operations_bundle,
    evaluate_deterministic_insights,
    export_report_to_storage,
    get_dataset_spec,
    run_allowlisted_report,
)


def _parse_range(request: Request) -> tuple[date, date]:
    today = timezone.localdate()
    d_from_raw = request.query_params.get('dateFrom')
    d_to_raw = request.query_params.get('dateTo')
    try:
        d_to = date.fromisoformat(d_to_raw[:10]) if d_to_raw else today
    except ValueError:
        d_to = today
    try:
        d_from = date.fromisoformat(d_from_raw[:10]) if d_from_raw else (d_to - timedelta(days=30))
    except ValueError:
        d_from = d_to - timedelta(days=30)
    return d_from, d_to


class ExecutiveAnalyticsView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.view_executive',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_executive_retrieve',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        d_from, d_to = _parse_range(request)
        return Response(build_executive_analytics(request.tenant, d_from, d_to), status=status.HTTP_200_OK)


class OperationsAnalyticsView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.view_executive',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_operations_retrieve',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        d_from, d_to = _parse_range(request)
        return Response(build_operations_bundle(request.tenant, d_from, d_to), status=status.HTTP_200_OK)


class DemandForecastingView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.view_forecasting',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_forecasting_retrieve',
        parameters=[
            OpenApiParameter('asOfDate', str, required=False),
            OpenApiParameter('lookbackDays', int, required=False),
            OpenApiParameter('targetCoverDays', int, required=False),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        raw_dt = request.query_params.get('asOfDate')
        try:
            as_of = date.fromisoformat(raw_dt[:10]) if raw_dt else timezone.localdate()
        except ValueError:
            as_of = timezone.localdate()
        try:
            lookback = int(request.query_params.get('lookbackDays') or 22)
        except ValueError:
            lookback = 22
        try:
            cover = int(request.query_params.get('targetCoverDays') or 21)
        except ValueError:
            cover = 21
        return Response(
            build_demand_forecast(request.tenant, as_of_date=as_of, lookback_days=lookback, target_cover_days=cover),
            status=status.HTTP_200_OK,
        )


class CustomReportCatalogView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.build_reports', 'analytics.export_reports')

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_reports_catalog_retrieve',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        is_owner = bool(getattr(request.membership, 'is_owner', False))
        perms = set(getattr(request, 'tenant_permissions', set()))
        visible = [
            d for d in CUSTOM_REPORT_DATASETS
            if is_owner or d['required_permission'] in perms
        ]
        return Response({'max_export_rows': MAX_CUSTOM_REPORT_ROWS, 'datasets': visible}, status=status.HTTP_200_OK)


class RunCustomReportView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.build_reports',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_reports_run',
        request=CustomReportRunInputSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CustomReportRunInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        res = run_allowlisted_report(
            tenant=request.tenant,
            tenant_permissions=set(getattr(request, 'tenant_permissions', set())),
            is_owner=bool(getattr(request.membership, 'is_owner', False)),
            dataset=data['dataset'],
            columns=data.get('columns') or [],
            date_from=data.get('date_from', ''),
            date_to=data.get('date_to', ''),
            status_filter=data.get('status', 'all'),
            search=data.get('search', ''),
        )
        return Response(res, status=status.HTTP_200_OK)


class ExportCustomReportView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.export_reports',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_reports_export',
        request=ExportReportInputSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = ExportReportInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        out = export_report_to_storage(
            tenant=request.tenant,
            user=request.user,
            tenant_permissions=set(getattr(request, 'tenant_permissions', set())),
            is_owner=bool(getattr(request.membership, 'is_owner', False)),
            dataset=data['dataset'],
            columns=data.get('columns') or [],
            file_format=data.get('format', 'csv'),
            date_from=data.get('date_from', ''),
            date_to=data.get('date_to', ''),
            status_filter=data.get('status', 'all'),
            search=data.get('search', ''),
        )
        return Response(
            {
                'audit': CustomReportExportSerializer(
                    out['export_obj'],
                    context={'download_url_override': out['download_url']},
                ).data,
                'filename': out['filename'],
                'mime_type': out['mime_type'],
                'content_text': out['content_text'],
                'headers': out['headers'],
                'rows': out['rows'],
            },
            status=status.HTTP_200_OK,
        )


class ExportHistoryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.export_reports',)
    pagination_class = None

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_exports_list',
        responses={200: CustomReportExportSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = CustomReportExport.objects.filter(tenant=request.tenant).select_related('stored_file')
        return Response(CustomReportExportSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class ScheduledReportListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.export_reports',)
    pagination_class = None

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_scheduled_reports_list',
        responses={200: ScheduledReportDefinitionSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = ScheduledReportDefinition.objects.filter(tenant=request.tenant)
        return Response(ScheduledReportDefinitionSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_scheduled_reports_create',
        request=CreateScheduledReportSerializer,
        responses={201: ScheduledReportDefinitionSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateScheduledReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        spec = get_dataset_spec(data['dataset'])
        if spec is None:
            raise AppBaseException('Invalid dataset selected.', code='INVALID_REPORT_DATASET', status_code=400)

        is_owner = bool(getattr(request.membership, 'is_owner', False))
        perms = set(getattr(request, 'tenant_permissions', set()))
        if not is_owner and spec['required_permission'] not in perms:
            raise AppBaseException(f'Missing permission {spec["required_permission"]}.', code='DATASET_PERMISSION_DENIED', status_code=403)

        allowed = {f['key'] for f in spec['fields']}
        cols = data.get('columns') or list(spec['default_columns'])
        for c in cols:
            if c not in allowed:
                raise AppBaseException(f'Invalid column "{c}".', code='INVALID_REPORT_FIELD', status_code=400)

        sch = ScheduledReportDefinition.objects.create(
            tenant=request.tenant,
            schedule_number=next_document_number(request.tenant, 'SCH'),
            name=data['name'].strip(),
            dataset=spec['id'],
            columns=cols,
            file_format=data['format'],
            frequency=data['frequency'],
            timezone_name=request.tenant.timezone or 'Asia/Kolkata',
            recipients=data['recipients'],
            enabled=True,
            is_mock_schedule=False,
            created_by_name=request.user.full_name or request.user.email,
        )
        return Response(ScheduledReportDefinitionSerializer(sch).data, status=status.HTTP_201_CREATED)


class ScheduledReportActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.export_reports',)

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_scheduled_report_action',
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, schedule_id: str, action: str) -> Response:
        sch = ScheduledReportDefinition.objects.select_for_update().filter(id=schedule_id, tenant=request.tenant).first()
        if sch is None:
            raise AppBaseException('Scheduled report not found.', code='SCHEDULE_NOT_FOUND', status_code=404)

        if action == 'toggle':
            sch.enabled = not sch.enabled
            sch.save(update_fields=['enabled', 'updated_at'])
            return Response({'schedule': ScheduledReportDefinitionSerializer(sch).data}, status=status.HTTP_200_OK)

        if action == 'run-now':
            out = export_report_to_storage(
                tenant=request.tenant,
                user=request.user,
                tenant_permissions=set(getattr(request, 'tenant_permissions', set())),
                is_owner=bool(getattr(request.membership, 'is_owner', False)),
                dataset=sch.dataset,
                columns=sch.columns or [],
                file_format=sch.file_format,
                actor_label=f'{request.user.full_name or request.user.email} (Schedule {sch.schedule_number})',
            )
            sch.last_run_at = timezone.now()
            sch.save(update_fields=['last_run_at', 'updated_at'])
            return Response(
                {
                    'schedule': ScheduledReportDefinitionSerializer(sch).data,
                    'audit': CustomReportExportSerializer(
                        out['export_obj'],
                        context={'download_url_override': out['download_url']},
                    ).data,
                },
                status=status.HTTP_200_OK,
            )

        raise AppBaseException(f'Unsupported schedule action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)


class BusinessInsightsView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('analytics.view_insights', 'analytics.view_executive')
    pagination_class = None

    @extend_schema(
        tags=['Analytics'],
        operation_id='tenants_analytics_insights_list',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        d_from, d_to = _parse_range(request)
        return Response(evaluate_deterministic_insights(request.tenant, d_from, d_to), status=status.HTTP_200_OK)
