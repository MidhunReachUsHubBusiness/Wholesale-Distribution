from django.db import transaction
from django.db.models import Count, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tenancy.models import BusinessMembership
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import StorageLocation, Warehouse
from .serializers import (
    VALID_PARENT_LEVEL,
    StorageLocationSerializer,
    StorageLocationWriteSerializer,
    WarehouseSerializer,
    WarehouseWriteSerializer,
)


def _compute_location_full_path(parent: StorageLocation | None, name: str) -> str:
    clean_name = name.strip()
    if parent is None:
        return clean_name
    prefix = parent.full_path or parent.name
    return f'{prefix} / {clean_name}'


def _sync_location_descendants(loc: StorageLocation) -> None:
    for child in loc.children.all():
        child.full_path = _compute_location_full_path(loc, child.name)
        child.save(update_fields=['full_path', 'updated_at'])
        _sync_location_descendants(child)


def _validate_location_hierarchy(
    *,
    tenant,
    warehouse: Warehouse,
    level: str,
    parent_id,
    exclude_id=None,
) -> StorageLocation | None:
    expected_parent_level = VALID_PARENT_LEVEL[level]
    if expected_parent_level is None:
        if parent_id is not None:
            raise AppBaseException(
                'Top-level zones cannot have a parent location.',
                code='INVALID_LOCATION_HIERARCHY',
                status_code=400,
            )
        return None

    if not parent_id:
        raise AppBaseException(
            f'A {level} location requires a parent {expected_parent_level}.',
            code='INVALID_LOCATION_HIERARCHY',
            status_code=400,
        )
    parent = StorageLocation.objects.filter(
        id=parent_id,
        tenant=tenant,
        warehouse=warehouse,
    ).first()
    if parent is None or (exclude_id and str(parent.id) == str(exclude_id)):
        raise AppBaseException(
            'Parent storage location not found inside the selected warehouse.',
            code='INVALID_LOCATION_REFERENCE',
            status_code=400,
        )
    if parent.level != expected_parent_level:
        raise AppBaseException(
            f'A {level} must be placed inside a {expected_parent_level}.',
            code='INVALID_LOCATION_HIERARCHY',
            status_code=400,
        )
    return parent


class WarehouseListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('warehouses.view',),
        'POST': ('warehouses.create',),
    }

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_warehouses_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('type', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('sortBy', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: WarehouseSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            Warehouse.objects.filter(tenant=request.tenant)
            .select_related('manager_employee__user')
            .prefetch_related('assigned_employees')
            .annotate(
                _location_count=Count('locations', distinct=True),
                _tracked_product_count=Count('inventory_stocks__product_id', distinct=True),
            )
        )
        search = (request.query_params.get('search') or '').strip()
        wh_type = (request.query_params.get('type') or 'all').strip()
        wh_status = (request.query_params.get('status') or 'all').strip()
        sort_by = (request.query_params.get('sortBy') or 'name').strip()

        if search:
            qs = qs.filter(
                Q(name__icontains=search) | Q(code__icontains=search) | Q(city__icontains=search)
            )
        if wh_type != 'all':
            qs = qs.filter(warehouse_type=wh_type)
        if wh_status != 'all':
            qs = qs.filter(status=wh_status)

        if sort_by == 'locations':
            qs = qs.order_by('-_location_count', 'name')
        elif sort_by == 'recent':
            qs = qs.order_by('-created_at')
        else:
            qs = qs.order_by('name')

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = WarehouseSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_warehouses_create',
        request=WarehouseWriteSerializer,
        responses={201: WarehouseSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = WarehouseWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        code_upper = data['code'].strip().upper()
        if Warehouse.objects.filter(tenant=request.tenant, code=code_upper).exists():
            raise AppBaseException(
                f'Warehouse code "{code_upper}" already exists.',
                code='DUPLICATE_WAREHOUSE_CODE',
                status_code=409,
                field_errors={'code': 'Warehouse code must be unique.'},
            )

        is_first = not Warehouse.objects.filter(tenant=request.tenant).exists()
        is_default = bool(data.get('is_default')) or is_first
        if is_default:
            Warehouse.objects.filter(tenant=request.tenant, is_default=True).update(is_default=False)

        mgr = None
        if data.get('manager_employee_id'):
            mgr = BusinessMembership.objects.filter(
                id=data['manager_employee_id'],
                tenant=request.tenant,
                status=BusinessMembership.Status.ACTIVE,
            ).first()

        wh = Warehouse.objects.create(
            tenant=request.tenant,
            name=data['name'].strip(),
            code=code_upper,
            warehouse_type=data['type'],
            description=data.get('description', '').strip(),
            status=data['status'],
            contact_person=data['contact_person'].strip(),
            phone=data['phone'].strip(),
            email=data.get('email', '').strip(),
            address_line1=data['address_line1'].strip(),
            address_line2=data.get('address_line2', '').strip(),
            city=data['city'].strip(),
            district=data.get('district', '').strip(),
            state=data['state'].strip(),
            postal_code=data['postal_code'].strip(),
            country=data['country'].strip(),
            manager_employee=mgr,
            is_default=is_default,
            storage_capacity=data.get('storage_capacity', '').strip(),
            notes=data.get('notes', '').strip(),
        )
        emp_ids = data.get('assigned_employee_ids') or []
        if emp_ids:
            valid_emps = BusinessMembership.objects.filter(tenant=request.tenant, id__in=emp_ids)
            wh.assigned_employees.set(valid_emps)
        return Response(WarehouseSerializer(wh).data, status=status.HTTP_201_CREATED)


class WarehouseDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('warehouses.view',),
        'PATCH': ('warehouses.update',),
        'DELETE': ('warehouses.delete',),
    }

    def _get_warehouse(self, tenant, warehouse_id: str) -> Warehouse:
        wh = (
            Warehouse.objects.filter(id=warehouse_id, tenant=tenant)
            .select_related('manager_employee__user')
            .prefetch_related('assigned_employees')
            .first()
        )
        if wh is None:
            raise AppBaseException('Warehouse not found.', code='WAREHOUSE_NOT_FOUND', status_code=404)
        return wh

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_warehouses_retrieve',
        responses={200: WarehouseSerializer},
    )
    def get(self, request: Request, tenant_id: str, warehouse_id: str) -> Response:
        wh = self._get_warehouse(request.tenant, warehouse_id)
        return Response(WarehouseSerializer(wh).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_warehouses_partial_update',
        request=WarehouseWriteSerializer,
        responses={200: WarehouseSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, warehouse_id: str) -> Response:
        wh = self._get_warehouse(request.tenant, warehouse_id)
        serializer = WarehouseWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'code' in data:
            code_upper = data['code'].strip().upper()
            if Warehouse.objects.filter(tenant=request.tenant, code=code_upper).exclude(id=wh.id).exists():
                raise AppBaseException(
                    f'Warehouse code "{code_upper}" already exists.',
                    code='DUPLICATE_WAREHOUSE_CODE',
                    status_code=409,
                    field_errors={'code': 'Warehouse code must be unique.'},
                )
            wh.code = code_upper

        if data.get('is_default') is True:
            Warehouse.objects.filter(tenant=request.tenant, is_default=True).exclude(id=wh.id).update(
                is_default=False
            )
            wh.is_default = True

        field_map = {
            'name': 'name',
            'type': 'warehouse_type',
            'description': 'description',
            'status': 'status',
            'contact_person': 'contact_person',
            'phone': 'phone',
            'email': 'email',
            'address_line1': 'address_line1',
            'address_line2': 'address_line2',
            'city': 'city',
            'district': 'district',
            'state': 'state',
            'postal_code': 'postal_code',
            'country': 'country',
            'storage_capacity': 'storage_capacity',
            'notes': 'notes',
        }
        for src_key, model_field in field_map.items():
            if src_key in data:
                val = data[src_key]
                setattr(wh, model_field, val.strip() if isinstance(val, str) else val)

        if 'manager_employee_id' in data:
            mgr_id = data['manager_employee_id']
            wh.manager_employee = (
                BusinessMembership.objects.filter(id=mgr_id, tenant=request.tenant).first()
                if mgr_id
                else None
            )

        wh.save()

        if 'assigned_employee_ids' in data:
            valid_emps = BusinessMembership.objects.filter(
                tenant=request.tenant,
                id__in=data['assigned_employee_ids'],
            )
            wh.assigned_employees.set(valid_emps)

        return Response(WarehouseSerializer(wh).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_warehouses_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'WarehouseDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, warehouse_id: str) -> Response:
        wh = self._get_warehouse(request.tenant, warehouse_id)
        if wh.is_default:
            raise AppBaseException(
                'Set another warehouse as default before removing this warehouse.',
                code='DEFAULT_WAREHOUSE_PROTECTED',
                status_code=400,
            )
        if wh.inventory_stocks.filter(Q(available_quantity__gt=0) | Q(reserved_quantity__gt=0)).exists():
            raise AppBaseException(
                'Transfer out active stock before deleting this warehouse.',
                code='WAREHOUSE_HAS_STOCK',
                status_code=400,
            )
        wh.delete()
        return Response({'success': True}, status=status.HTTP_200_OK)


class StorageLocationListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('warehouses.view',),
        'POST': ('warehouses.manage_locations',),
    }
    pagination_class = None

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_storage_locations_list',
        parameters=[
            OpenApiParameter('warehouseId', str, required=False),
            OpenApiParameter('search', str, required=False),
        ],
        responses={200: StorageLocationSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = StorageLocation.objects.filter(tenant=request.tenant).select_related('warehouse')
        wh_id = (request.query_params.get('warehouseId') or '').strip()
        search = (request.query_params.get('search') or '').strip()
        if wh_id and wh_id != 'all':
            qs = qs.filter(warehouse_id=wh_id)
        if search:
            qs = qs.filter(
                Q(name__icontains=search) | Q(code__icontains=search) | Q(full_path__icontains=search)
            )
        return Response(StorageLocationSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_storage_locations_create',
        request=StorageLocationWriteSerializer,
        responses={201: StorageLocationSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = StorageLocationWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        wh = Warehouse.objects.filter(id=data.get('warehouse_id'), tenant=request.tenant).first()
        if wh is None:
            raise AppBaseException('Warehouse not found.', code='WAREHOUSE_NOT_FOUND', status_code=404)

        code_upper = data['code'].strip().upper()
        if StorageLocation.objects.filter(warehouse=wh, code=code_upper).exists():
            raise AppBaseException(
                f'Storage location code "{code_upper}" already exists in {wh.name}.',
                code='DUPLICATE_LOCATION_CODE',
                status_code=409,
                field_errors={'code': 'Code must be unique inside this warehouse.'},
            )

        parent = _validate_location_hierarchy(
            tenant=request.tenant,
            warehouse=wh,
            level=data['level'],
            parent_id=data.get('parent_id'),
        )
        loc = StorageLocation.objects.create(
            tenant=request.tenant,
            warehouse=wh,
            parent=parent,
            level=data['level'],
            name=data['name'].strip(),
            code=code_upper,
            capacity_notes=data.get('capacity_notes', '').strip(),
            status=data['status'],
            full_path=_compute_location_full_path(parent, data['name']),
        )
        return Response(StorageLocationSerializer(loc).data, status=status.HTTP_201_CREATED)


class StorageLocationDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('warehouses.manage_locations',)

    @extend_schema(
        tags=['Warehouses'],
        operation_id='tenants_storage_locations_partial_update',
        request=StorageLocationWriteSerializer,
        responses={200: StorageLocationSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, location_id: str) -> Response:
        loc = (
            StorageLocation.objects.filter(id=location_id, tenant=request.tenant)
            .select_related('warehouse', 'parent')
            .first()
        )
        if loc is None:
            raise AppBaseException('Storage location not found.', code='LOCATION_NOT_FOUND', status_code=404)

        serializer = StorageLocationWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'code' in data:
            code_upper = data['code'].strip().upper()
            if StorageLocation.objects.filter(warehouse=loc.warehouse, code=code_upper).exclude(id=loc.id).exists():
                raise AppBaseException(
                    f'Storage location code "{code_upper}" already exists in {loc.warehouse.name}.',
                    code='DUPLICATE_LOCATION_CODE',
                    status_code=409,
                )
            loc.code = code_upper

        if 'level' in data or 'parent_id' in data:
            new_level = data.get('level', loc.level)
            new_parent_id = data.get('parent_id', loc.parent_id)
            loc.parent = _validate_location_hierarchy(
                tenant=request.tenant,
                warehouse=loc.warehouse,
                level=new_level,
                parent_id=new_parent_id,
                exclude_id=loc.id,
            )
            loc.level = new_level

        if 'name' in data:
            loc.name = data['name'].strip()
        if 'capacity_notes' in data:
            loc.capacity_notes = data['capacity_notes'].strip()
        if 'status' in data:
            loc.status = data['status']

        loc.full_path = _compute_location_full_path(loc.parent, loc.name)
        loc.save()
        _sync_location_descendants(loc)
        return Response(StorageLocationSerializer(loc).data, status=status.HTTP_200_OK)
