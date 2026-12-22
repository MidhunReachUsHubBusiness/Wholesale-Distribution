from decimal import Decimal

from django.db import transaction
from django.db.models import F, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Product, ProductVariant
from apps.core.services import next_document_number
from apps.suppliers.models import Supplier
from apps.warehouses.models import StorageLocation, Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import (
    InventoryBatch,
    InventoryCostLayer,
    InventoryStock,
    LowStockRequisitionRecord,
    StockMovement,
    StockTransfer,
)
from .serializers import (
    CreateBatchSerializer,
    CreateLowStockRequisitionSerializer,
    CreateStockAdjustmentSerializer,
    CreateStockTransferSerializer,
    InventoryBatchSerializer,
    InventoryStockViewSerializer,
    LowStockRequisitionSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
    UpdateTransferStatusSerializer,
)
from .services import (
    apply_stock_adjustment,
    compute_batch_status,
    execute_transfer_transition,
    from_minor,
    to_minor,
)


def _build_wac_map(tenant) -> dict:
    layers = InventoryCostLayer.objects.filter(tenant=tenant)
    return {(layer.product_id, layer.variant_id): int(layer.unit_wac_minor) for layer in layers}


class InventoryOverviewView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('inventory.view',)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_overview_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('productId', str, required=False),
            OpenApiParameter('warehouseId', str, required=False),
            OpenApiParameter('categoryId', str, required=False),
            OpenApiParameter('stockStatus', str, required=False),
            OpenApiParameter('sortBy', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={
            200: inline_serializer(
                'StockOverviewResponse',
                fields={
                    'metrics': drf_serializers.DictField(),
                    'items': InventoryStockViewSerializer(many=True),
                    'total': drf_serializers.IntegerField(),
                    'page': drf_serializers.IntegerField(),
                    'page_size': drf_serializers.IntegerField(),
                    'total_pages': drf_serializers.IntegerField(),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        all_rows = (
            InventoryStock.objects.filter(tenant=request.tenant)
            .select_related('product__category', 'product__primary_unit', 'variant', 'warehouse', 'location')
            .all()
        )
        wac_map = _build_wac_map(request.tenant)

        tracked_products = set()
        total_qty = Decimal('0.000')
        total_val_minor = 0
        low_count = 0
        out_count = 0

        for row in all_rows:
            tracked_products.add(row.product_id)
            sellable = row.available_quantity + row.reserved_quantity
            total_qty += sellable + row.damaged_quantity
            unit_minor = wac_map.get((row.product_id, row.variant_id))
            if unit_minor is None:
                base_price = row.variant.purchase_price if row.variant else row.product.purchase_price
                unit_minor = to_minor(base_price)
            total_val_minor += int((sellable * Decimal(unit_minor)).to_integral_value())
            if row.available_quantity <= Decimal('0.000'):
                out_count += 1
            elif row.available_quantity <= row.product.reorder_level:
                low_count += 1

        expiring_count = sum(
            1
            for b in InventoryBatch.objects.filter(tenant=request.tenant)
            if compute_batch_status(b) == 'expiring_soon'
        )
        metrics = {
            'total_tracked_products': len(tracked_products),
            'total_stock_quantity': float(total_qty),
            'total_inventory_value': from_minor(total_val_minor),
            'valuation_method': 'WAC',
            'valuation_limitation_note': (
                'Valued using perpetual Weighted Average Cost across physical sellable units (Available + Reserved); '
                'initial pre-go-live stock uses baseline unit purchase price.'
            ),
            'low_stock_count': low_count,
            'out_of_stock_count': out_count,
            'expiring_batches_count': expiring_count,
        }

        qs = all_rows
        search = (request.query_params.get('search') or '').strip()
        product_id = (request.query_params.get('productId') or 'all').strip()
        wh_id = (request.query_params.get('warehouseId') or 'all').strip()
        cat_id = (request.query_params.get('categoryId') or 'all').strip()
        stock_status = (request.query_params.get('stockStatus') or 'all').strip()
        sort_by = (request.query_params.get('sortBy') or 'product').strip()

        if search:
            qs = qs.filter(
                Q(product__name__icontains=search)
                | Q(product__sku__icontains=search)
                | Q(warehouse__name__icontains=search)
            )
        if product_id != 'all':
            qs = qs.filter(product_id=product_id)
        if wh_id != 'all':
            qs = qs.filter(warehouse_id=wh_id)
        if cat_id != 'all':
            qs = qs.filter(product__category_id=cat_id)
        if stock_status == 'out_of_stock':
            qs = qs.filter(available_quantity__lte=0)
        elif stock_status == 'low_stock':
            qs = qs.filter(available_quantity__gt=0, available_quantity__lte=F('product__reorder_level'))
        elif stock_status == 'in_stock':
            qs = qs.filter(available_quantity__gt=F('product__reorder_level'))

        if sort_by == 'qty_asc':
            qs = qs.order_by('available_quantity', 'product__name')
        elif sort_by == 'qty_desc':
            qs = qs.order_by('-available_quantity', 'product__name')
        elif sort_by == 'updated':
            qs = qs.order_by('-updated_at')
        else:
            qs = qs.order_by('product__name', 'warehouse__name')

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = InventoryStockViewSerializer(page, many=True, context={'wac_map': wac_map})
        res = paginator.get_paginated_response(serializer.data)
        res.data['metrics'] = metrics
        return res


class ProductInventoryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('products.view',)
    pagination_class = None

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_by_product_list',
        responses={200: InventoryStockViewSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str, product_id: str) -> Response:
        rows = InventoryStock.objects.filter(
            tenant=request.tenant,
            product_id=product_id,
        ).select_related('product__category', 'product__primary_unit', 'variant', 'warehouse', 'location')
        wac_map = _build_wac_map(request.tenant)
        return Response(InventoryStockViewSerializer(rows, many=True, context={'wac_map': wac_map}).data, status=status.HTTP_200_OK)


class WarehouseInventoryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('warehouses.view',)
    pagination_class = None

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_by_warehouse_list',
        responses={200: InventoryStockViewSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str, warehouse_id: str) -> Response:
        rows = InventoryStock.objects.filter(
            tenant=request.tenant,
            warehouse_id=warehouse_id,
        ).select_related('product__category', 'product__primary_unit', 'variant', 'warehouse', 'location')
        wac_map = _build_wac_map(request.tenant)
        return Response(InventoryStockViewSerializer(rows, many=True, context={'wac_map': wac_map}).data, status=status.HTTP_200_OK)


class StockMovementListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('inventory.view_movements',)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_movements_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('productId', str, required=False),
            OpenApiParameter('warehouseId', str, required=False),
            OpenApiParameter('movementType', str, required=False),
            OpenApiParameter('dateFrom', str, required=False),
            OpenApiParameter('dateTo', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: StockMovementSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            StockMovement.objects.filter(tenant=request.tenant)
            .select_related('product', 'variant', 'warehouse', 'location')
            .order_by('-created_at')
        )
        search = (request.query_params.get('search') or '').strip()
        product_id = (request.query_params.get('productId') or 'all').strip()
        wh_id = (request.query_params.get('warehouseId') or 'all').strip()
        mov_type = (request.query_params.get('movementType') or 'all').strip()
        date_from = (request.query_params.get('dateFrom') or '').strip()
        date_to = (request.query_params.get('dateTo') or '').strip()

        if search:
            qs = qs.filter(
                Q(reference_number__icontains=search)
                | Q(product__name__icontains=search)
                | Q(product__sku__icontains=search)
                | Q(performed_by_name__icontains=search)
            )
        if product_id != 'all':
            qs = qs.filter(product_id=product_id)
        if wh_id != 'all':
            qs = qs.filter(warehouse_id=wh_id)
        if mov_type != 'all':
            qs = qs.filter(movement_type=mov_type)
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(StockMovementSerializer(page, many=True).data)


class StockAdjustmentCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('inventory.adjust',)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_adjustments_create',
        request=CreateStockAdjustmentSerializer,
        responses={
            201: inline_serializer(
                'StockAdjustmentResponse',
                fields={
                    'stock': InventoryStockViewSerializer(),
                    'movement': StockMovementSerializer(),
                },
            )
        },
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateStockAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        product = Product.objects.filter(id=data['product_id'], tenant=request.tenant).first()
        warehouse = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
        if product is None or warehouse is None:
            raise AppBaseException('Valid product and warehouse are required.', code='INVALID_REFERENCE', status_code=404)

        variant = (
            ProductVariant.objects.filter(id=data['variant_id'], product=product, tenant=request.tenant).first()
            if data.get('variant_id')
            else None
        )
        if data.get('variant_id') and variant is None:
            raise AppBaseException('Product variant not found.', code='INVALID_VARIANT', status_code=404)

        location = None
        if data.get('location_id'):
            location = StorageLocation.objects.filter(
                id=data['location_id'],
                warehouse=warehouse,
                tenant=request.tenant,
            ).first()
            if location is None:
                raise AppBaseException(
                    'Selected storage location does not belong to the chosen warehouse.',
                    code='INVALID_LOCATION',
                    status_code=400,
                )

        stock, movement = apply_stock_adjustment(
            tenant=request.tenant,
            user=request.user,
            product=product,
            warehouse=warehouse,
            counted_physical_quantity=data['counted_physical_quantity'],
            reason=data['reason'],
            damaged_delta=data.get('damaged_delta', Decimal('0.000')),
            variant=variant,
            location=location,
            notes=data.get('notes', ''),
        )
        wac_map = _build_wac_map(request.tenant)
        return Response(
            {
                'stock': InventoryStockViewSerializer(stock, context={'wac_map': wac_map}).data,
                'movement': StockMovementSerializer(movement).data,
            },
            status=status.HTTP_201_CREATED,
        )


class StockTransferListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('inventory.view',), 'POST': ('inventory.transfer',)}
    pagination_class = None

    @extend_schema(tags=['Inventory'], operation_id='tenants_inventory_transfers_list', responses={200: StockTransferSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            StockTransfer.objects.filter(tenant=request.tenant)
            .select_related('source_warehouse', 'destination_warehouse', 'product', 'variant', 'source_location', 'destination_location')
            .order_by('-created_at')
        )
        return Response(StockTransferSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_transfers_create',
        request=CreateStockTransferSerializer,
        responses={201: StockTransferSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateStockTransferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if data['source_warehouse_id'] == data['destination_warehouse_id']:
            raise AppBaseException('Source and destination warehouses must be different.', code='SAME_WAREHOUSE_TRANSFER', status_code=400)

        product = Product.objects.filter(id=data['product_id'], tenant=request.tenant).first()
        src_wh = Warehouse.objects.filter(id=data['source_warehouse_id'], tenant=request.tenant).first()
        dst_wh = Warehouse.objects.filter(id=data['destination_warehouse_id'], tenant=request.tenant).first()
        if product is None or src_wh is None or dst_wh is None:
            raise AppBaseException('Valid product, source warehouse, and destination warehouse are required.', code='INVALID_TRANSFER_REFERENCE', status_code=404)
        if product.status != Product.Status.ACTIVE:
            raise AppBaseException('Inactive products cannot be included in stock transfers.', code='INACTIVE_PRODUCT', status_code=400)

        variant = (
            ProductVariant.objects.filter(id=data['variant_id'], product=product, tenant=request.tenant).first()
            if data.get('variant_id')
            else None
        )
        src_stock_qs = InventoryStock.objects.filter(tenant=request.tenant, product=product, warehouse=src_wh)
        src_stock_qs = src_stock_qs.filter(variant=variant) if variant else src_stock_qs.filter(variant__isnull=True)
        src_stock = src_stock_qs.first()
        avail = src_stock.available_quantity if src_stock else Decimal('0.000')
        if data['quantity'] > avail:
            raise AppBaseException(
                f'Transfer quantity ({data["quantity"]}) exceeds available stock ({avail}) in {src_wh.name}.',
                code='INSUFFICIENT_SOURCE_STOCK',
                status_code=400,
            )

        src_loc = (
            StorageLocation.objects.filter(id=data['source_location_id'], warehouse=src_wh, tenant=request.tenant).first()
            if data.get('source_location_id')
            else None
        )
        if data.get('source_location_id') and src_loc is None:
            raise AppBaseException('Source location must belong to source warehouse.', code='INVALID_LOCATION', status_code=400)

        dst_loc = (
            StorageLocation.objects.filter(id=data['destination_location_id'], warehouse=dst_wh, tenant=request.tenant).first()
            if data.get('destination_location_id')
            else None
        )
        if data.get('destination_location_id') and dst_loc is None:
            raise AppBaseException('Destination location must belong to destination warehouse.', code='INVALID_LOCATION', status_code=400)

        transfer = StockTransfer.objects.create(
            tenant=request.tenant,
            transfer_number=next_document_number(request.tenant, 'TRF'),
            source_warehouse=src_wh,
            destination_warehouse=dst_wh,
            product=product,
            variant=variant,
            source_location=src_loc,
            destination_location=dst_loc,
            quantity=data['quantity'],
            status=data['initial_status'],
            notes=data.get('notes', '').strip(),
            created_by_name=request.user.full_name or request.user.email,
        )
        return Response(StockTransferSerializer(transfer).data, status=status.HTTP_201_CREATED)


class StockTransferStatusView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('inventory.approve_transfer',)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_transfers_status_update',
        request=UpdateTransferStatusSerializer,
        responses={200: StockTransferSerializer},
    )
    def patch(self, request: Request, tenant_id: str, transfer_id: str) -> Response:
        transfer = StockTransfer.objects.filter(id=transfer_id, tenant=request.tenant).first()
        if transfer is None:
            raise AppBaseException('Stock transfer not found.', code='TRANSFER_NOT_FOUND', status_code=404)
        serializer = UpdateTransferStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = execute_transfer_transition(
            transfer=transfer,
            next_status=serializer.validated_data['status'],
            user=request.user,
        )
        return Response(StockTransferSerializer(updated).data, status=status.HTTP_200_OK)


class LowStockView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('inventory.view',)
    pagination_class = None

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_low_stock_list',
        parameters=[OpenApiParameter('warehouseId', str, required=False), OpenApiParameter('search', str, required=False)],
        responses={
            200: inline_serializer(
                'LowStockItemResponse',
                many=True,
                fields={
                    'id': drf_serializers.CharField(),
                    'product_id': drf_serializers.UUIDField(),
                    'product_name': drf_serializers.CharField(),
                    'sku': drf_serializers.CharField(),
                    'variant_id': drf_serializers.UUIDField(allow_null=True),
                    'variant_name': drf_serializers.CharField(allow_null=True),
                    'warehouse_id': drf_serializers.UUIDField(),
                    'warehouse_name': drf_serializers.CharField(),
                    'available_quantity': drf_serializers.FloatField(),
                    'reorder_level': drf_serializers.FloatField(),
                    'min_stock_level': drf_serializers.FloatField(),
                    'preferred_supplier_id': drf_serializers.UUIDField(allow_null=True),
                    'preferred_supplier_name': drf_serializers.CharField(allow_null=True),
                    'unit_short_name': drf_serializers.CharField(),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            InventoryStock.objects.filter(
                tenant=request.tenant,
                available_quantity__lte=F('product__reorder_level'),
            )
            .select_related('product__primary_unit', 'product__preferred_supplier', 'variant', 'warehouse')
            .order_by('available_quantity', 'product__name')
        )
        wh_id = (request.query_params.get('warehouseId') or 'all').strip()
        search = (request.query_params.get('search') or '').strip()
        if wh_id != 'all':
            qs = qs.filter(warehouse_id=wh_id)
        if search:
            qs = qs.filter(Q(product__name__icontains=search) | Q(product__sku__icontains=search))

        items = [
            {
                'id': str(s.id),
                'productId': str(s.product_id),
                'productName': s.product.name,
                'sku': s.variant.sku if s.variant else s.product.sku,
                'variantId': str(s.variant_id) if s.variant_id else None,
                'variantName': s.variant.name if s.variant else None,
                'warehouseId': str(s.warehouse_id),
                'warehouseName': s.warehouse.name,
                'availableQuantity': float(s.available_quantity),
                'reorderLevel': float(s.product.reorder_level),
                'minStockLevel': float(s.product.min_stock_level),
                'preferredSupplierId': str(s.product.preferred_supplier_id) if s.product.preferred_supplier_id else None,
                'preferredSupplierName': s.product.preferred_supplier.name if s.product.preferred_supplier else None,
                'unitShortName': s.product.primary_unit.short_name,
            }
            for s in qs
        ]
        return Response(items, status=status.HTTP_200_OK)


class LowStockRequisitionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('inventory.view',), 'POST': ('inventory.create_requisition',)}
    pagination_class = None

    @extend_schema(tags=['Inventory'], operation_id='tenants_inventory_requisitions_list', responses={200: LowStockRequisitionSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = LowStockRequisitionRecord.objects.filter(tenant=request.tenant).select_related(
            'product', 'warehouse', 'preferred_supplier'
        )
        return Response(LowStockRequisitionSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_requisitions_create',
        request=CreateLowStockRequisitionSerializer,
        responses={201: LowStockRequisitionSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateLowStockRequisitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = Product.objects.filter(id=data['product_id'], tenant=request.tenant).select_related('preferred_supplier').first()
        warehouse = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
        if product is None or warehouse is None:
            raise AppBaseException('Product and warehouse are required.', code='INVALID_REFERENCE', status_code=404)

        rec = LowStockRequisitionRecord.objects.create(
            tenant=request.tenant,
            requisition_number=next_document_number(request.tenant, 'PR'),
            product=product,
            warehouse=warehouse,
            requested_quantity=data['requested_quantity'],
            preferred_supplier=product.preferred_supplier,
            notes=data.get('notes', '').strip(),
            status=LowStockRequisitionRecord.Status.DRAFT_MOCK,
            created_by_name=request.user.full_name or request.user.email,
        )
        return Response(LowStockRequisitionSerializer(rec).data, status=status.HTTP_201_CREATED)


class BatchListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('inventory.view',), 'POST': ('inventory.manage_batches',)}
    pagination_class = None

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_batches_list',
        parameters=[
            OpenApiParameter('productId', str, required=False),
            OpenApiParameter('warehouseId', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('expiringWithinDays', int, required=False),
            OpenApiParameter('warningThresholdDays', int, required=False),
        ],
        responses={200: InventoryBatchSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = InventoryBatch.objects.filter(tenant=request.tenant).select_related(
            'product', 'warehouse', 'location', 'supplier'
        )
        product_id = (request.query_params.get('productId') or 'all').strip()
        wh_id = (request.query_params.get('warehouseId') or 'all').strip()
        batch_status = (request.query_params.get('status') or 'all').strip()
        threshold = int(request.query_params.get('warningThresholdDays') or 30)
        expiring_within = request.query_params.get('expiringWithinDays')

        if product_id != 'all':
            qs = qs.filter(product_id=product_id)
        if wh_id != 'all':
            qs = qs.filter(warehouse_id=wh_id)

        rows = list(qs)
        if batch_status != 'all':
            rows = [b for b in rows if compute_batch_status(b, threshold) == batch_status]
        if expiring_within:
            days = int(expiring_within)
            from django.utils import timezone
            today = timezone.localdate()
            rows = [
                b
                for b in rows
                if b.expiry_date and 0 <= (b.expiry_date - today).days <= days
            ]

        return Response(
            InventoryBatchSerializer(rows, many=True, context={'warning_threshold_days': threshold}).data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=['Inventory'],
        operation_id='tenants_inventory_batches_create',
        request=CreateBatchSerializer,
        responses={201: InventoryBatchSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateBatchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        product = Product.objects.filter(id=data['product_id'], tenant=request.tenant).first()
        warehouse = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
        if product is None or warehouse is None:
            raise AppBaseException('Valid product and warehouse are required.', code='INVALID_REFERENCE', status_code=404)
        if product.status != Product.Status.ACTIVE:
            raise AppBaseException('Inactive products cannot receive new batches.', code='INACTIVE_PRODUCT', status_code=400)

        batch_num = data['batch_number'].strip().upper()
        if InventoryBatch.objects.filter(
            tenant=request.tenant,
            product=product,
            warehouse=warehouse,
            batch_number=batch_num,
        ).exists():
            raise AppBaseException(f'Batch "{batch_num}" already exists for this product in {warehouse.name}.', code='DUPLICATE_BATCH', status_code=409)

        location = (
            StorageLocation.objects.filter(id=data['location_id'], warehouse=warehouse, tenant=request.tenant).first()
            if data.get('location_id')
            else None
        )
        supplier = (
            Supplier.objects.filter(id=data['supplier_id'], tenant=request.tenant).first()
            if data.get('supplier_id')
            else None
        )

        batch = InventoryBatch.objects.create(
            tenant=request.tenant,
            product=product,
            batch_number=batch_num,
            warehouse=warehouse,
            location=location,
            manufacturing_date=data.get('manufacturing_date'),
            expiry_date=data.get('expiry_date'),
            quantity=data['quantity'],
            supplier=supplier,
            allocation_strategy=data['allocation_strategy'],
        )
        return Response(InventoryBatchSerializer(batch).data, status=status.HTTP_201_CREATED)
