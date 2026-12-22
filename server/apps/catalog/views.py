from decimal import Decimal

from django.db import transaction
from django.db.models import Count, ProtectedError, Q, Sum
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services import next_document_number
from apps.inventory.models import InventoryCostLayer, InventoryStock, StockMovement
from apps.suppliers.models import Supplier
from apps.suppliers.serializers import SupplierProductLinkSerializer
from apps.warehouses.models import Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import (
    Product,
    ProductActivityLog,
    ProductBrand,
    ProductCategory,
    ProductVariant,
    UnitConversionRule,
    UnitOfMeasurement,
)
from .serializers import (
    BrandWriteSerializer,
    BulkProductStatusSerializer,
    CategoryWriteSerializer,
    ProductActivitySerializer,
    ProductBrandSerializer,
    ProductCategorySerializer,
    ProductSerializer,
    ProductWriteSerializer,
    UnitOfMeasurementSerializer,
    UnitWriteSerializer,
)


def _to_minor(value: Decimal) -> int:
    return int((Decimal(str(value)) * Decimal('100')).to_integral_value())


def _sync_unit_conversions(product: Product, rules: list[dict]) -> None:
    product.unit_conversions.all().delete()
    if not rules:
        return
    unit_ids = {r['from_unit_id'] for r in rules} | {r['to_unit_id'] for r in rules}
    units_by_id = {u.id: u for u in UnitOfMeasurement.objects.filter(tenant=product.tenant, id__in=unit_ids)}
    for r in rules:
        fu = units_by_id.get(r['from_unit_id'])
        tu = units_by_id.get(r['to_unit_id'])
        if fu is None or tu is None:
            raise AppBaseException('Invalid unit ID in unit conversion rules.', code='INVALID_UNIT_REFERENCE', status_code=400)
        UnitConversionRule.objects.create(
            tenant=product.tenant,
            product=product,
            from_unit=fu,
            to_unit=tu,
            factor=r['factor'],
        )


def _sync_product_variants(product: Product, variants: list[dict]) -> None:
    keep_ids = []
    for idx, v in enumerate(variants):
        sku_upper = v['sku'].strip().upper()
        vid = v.get('id')
        obj = None
        if vid:
            obj = ProductVariant.objects.filter(id=vid, product=product, tenant=product.tenant).first()
        if obj is None:
            if ProductVariant.objects.filter(tenant=product.tenant, sku=sku_upper).exists():
                raise AppBaseException(
                    f'Variant SKU "{sku_upper}" already exists in this business.',
                    code='DUPLICATE_VARIANT_SKU',
                    status_code=409,
                )
            obj = ProductVariant.objects.create(
                tenant=product.tenant,
                product=product,
                sku=sku_upper,
                barcode=v.get('barcode', '').strip(),
                name=v['name'].strip(),
                attributes=v.get('attributes') or {},
                purchase_price=v['purchase_price'],
                selling_price=v['selling_price'],
                stock_tracking_ref=v.get('stock_tracking_ref', '').strip() or f'{sku_upper}-STK-{idx + 1}',
                status=v.get('status', ProductVariant.Status.ACTIVE),
            )
        else:
            if (
                ProductVariant.objects.filter(tenant=product.tenant, sku=sku_upper)
                .exclude(id=obj.id)
                .exists()
            ):
                raise AppBaseException(
                    f'Variant SKU "{sku_upper}" already exists in this business.',
                    code='DUPLICATE_VARIANT_SKU',
                    status_code=409,
                )
            obj.sku = sku_upper
            obj.barcode = v.get('barcode', '').strip()
            obj.name = v['name'].strip()
            obj.attributes = v.get('attributes') or {}
            obj.purchase_price = v['purchase_price']
            obj.selling_price = v['selling_price']
            obj.stock_tracking_ref = v.get('stock_tracking_ref', '').strip() or obj.stock_tracking_ref
            obj.status = v.get('status', ProductVariant.Status.ACTIVE)
            obj.save()
        keep_ids.append(obj.id)
    product.variants.exclude(id__in=keep_ids).delete()


class ProductListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('products.view',),
        'POST': ('products.create',),
    }

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('categoryId', str, required=False),
            OpenApiParameter('brandId', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('stockFilter', str, required=False),
            OpenApiParameter('sortBy', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: ProductSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            Product.objects.filter(tenant=request.tenant)
            .select_related('category', 'subcategory', 'brand', 'primary_unit', 'preferred_supplier')
            .prefetch_related('unit_conversions__from_unit', 'unit_conversions__to_unit', 'variants', 'inventory_stocks')
        )
        search = (request.query_params.get('search') or '').strip()
        category_id = (request.query_params.get('categoryId') or 'all').strip()
        brand_id = (request.query_params.get('brandId') or 'all').strip()
        prod_status = (request.query_params.get('status') or 'all').strip()
        stock_filter = (request.query_params.get('stockFilter') or 'all').strip()
        sort_by = (request.query_params.get('sortBy') or 'recent').strip()

        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(sku__icontains=search) | Q(barcode__icontains=search))
        if category_id != 'all':
            qs = qs.filter(Q(category_id=category_id) | Q(subcategory_id=category_id))
        if brand_id != 'all':
            qs = qs.filter(brand_id=brand_id)
        if prod_status != 'all':
            qs = qs.filter(status=prod_status)

        if stock_filter != 'all':
            qs = qs.annotate(_avail_sum=Sum('inventory_stocks__available_quantity'))
            if stock_filter == 'out_of_stock':
                qs = qs.filter(track_inventory=True).filter(Q(_avail_sum__isnull=True) | Q(_avail_sum__lte=0))
            elif stock_filter == 'low_stock':
                from django.db.models import F
                qs = qs.filter(track_inventory=True, _avail_sum__gt=0, _avail_sum__lte=F('reorder_level'))
            elif stock_filter == 'in_stock':
                from django.db.models import F
                qs = qs.filter(track_inventory=True, _avail_sum__gt=F('reorder_level'))

        if sort_by == 'name':
            qs = qs.order_by('name')
        elif sort_by == 'price_asc':
            qs = qs.order_by('wholesale_price', 'name')
        elif sort_by == 'price_desc':
            qs = qs.order_by('-wholesale_price', 'name')
        else:
            qs = qs.order_by('-created_at')

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = ProductSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_create',
        request=ProductWriteSerializer,
        responses={201: ProductSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = ProductWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        sku_upper = data['sku'].strip().upper()
        barcode_clean = data.get('barcode', '').strip()
        if Product.objects.filter(tenant=request.tenant, sku=sku_upper).exists():
            raise AppBaseException(
                f'SKU "{sku_upper}" already exists in this business.',
                code='DUPLICATE_SKU',
                status_code=409,
                field_errors={'sku': 'SKU must be unique within this business.'},
            )
        if barcode_clean and Product.objects.filter(tenant=request.tenant, barcode=barcode_clean).exists():
            raise AppBaseException(
                f'Barcode "{barcode_clean}" is already assigned to another product.',
                code='DUPLICATE_BARCODE',
                status_code=409,
                field_errors={'barcode': 'Barcode must be unique within this business.'},
            )

        category = ProductCategory.objects.filter(id=data['category_id'], tenant=request.tenant).first()
        unit = UnitOfMeasurement.objects.filter(id=data['primary_unit_id'], tenant=request.tenant).first()
        if category is None or unit is None:
            raise AppBaseException('Valid category and primary unit are required.', code='INVALID_REFERENCE', status_code=400)

        subcat = (
            ProductCategory.objects.filter(id=data['subcategory_id'], tenant=request.tenant).first()
            if data.get('subcategory_id')
            else None
        )
        brand = (
            ProductBrand.objects.filter(id=data['brand_id'], tenant=request.tenant).first()
            if data.get('brand_id')
            else None
        )
        supplier = (
            Supplier.objects.filter(id=data['preferred_supplier_id'], tenant=request.tenant).first()
            if data.get('preferred_supplier_id')
            else None
        )

        variants = data.get('variants') or []
        product = Product.objects.create(
            tenant=request.tenant,
            name=data['name'].strip(),
            sku=sku_upper,
            barcode=barcode_clean,
            description=data.get('description', '').strip(),
            image_url=data.get('image_url', '').strip(),
            product_type=data['product_type'],
            status=data['status'],
            category=category,
            subcategory=subcat,
            brand=brand,
            tags=data.get('tags') or [],
            primary_unit=unit,
            purchase_price=data['purchase_price'],
            wholesale_price=data['wholesale_price'],
            retail_price=data['retail_price'],
            min_selling_price=data['min_selling_price'],
            mrp=data['mrp'],
            tax_type=data['tax_type'],
            gst_rate=data['gst_rate'],
            has_variants=bool(data.get('has_variants') and variants),
            track_inventory=data['track_inventory'],
            track_batch_expiry=data['track_batch_expiry'],
            min_stock_level=data['min_stock_level'],
            reorder_level=data['reorder_level'],
            preferred_supplier=supplier,
        )
        _sync_unit_conversions(product, data.get('unit_conversions') or [])
        _sync_product_variants(product, variants)

        ProductActivityLog.objects.create(
            tenant=request.tenant,
            product=product,
            action='Product Created',
            actor_name=request.user.full_name or request.user.email,
            details=f'Created {product.name} ({product.sku}) with {product.gst_rate}% {product.tax_type}.',
        )

        opening_qty = data.get('opening_stock')
        opening_wh_id = data.get('opening_warehouse_id')
        if product.track_inventory and opening_qty and opening_qty > Decimal('0.000') and opening_wh_id:
            wh = Warehouse.objects.filter(id=opening_wh_id, tenant=request.tenant).first()
            if wh is None:
                raise AppBaseException('Opening warehouse not found in tenant.', code='INVALID_WAREHOUSE', status_code=400)
            unit_minor = _to_minor(product.purchase_price)
            total_cost_minor = int((Decimal(str(opening_qty)) * Decimal(unit_minor)).to_integral_value())

            InventoryStock.objects.create(
                tenant=request.tenant,
                product=product,
                variant=None,
                warehouse=wh,
                available_quantity=opening_qty,
                reserved_quantity=Decimal('0.000'),
                damaged_quantity=Decimal('0.000'),
            )
            InventoryCostLayer.objects.create(
                tenant=request.tenant,
                product=product,
                variant=None,
                total_quantity=opening_qty,
                total_cost_minor=total_cost_minor,
                unit_wac_minor=unit_minor,
            )
            mov = StockMovement.objects.create(
                tenant=request.tenant,
                reference_number=next_document_number(request.tenant, 'MOV'),
                product=product,
                variant=None,
                warehouse=wh,
                movement_type=StockMovement.MovementType.OPENING_STOCK,
                quantity_delta=opening_qty,
                quantity_after=opening_qty,
                unit_cost_minor=unit_minor,
                total_cost_minor=total_cost_minor,
                performed_by=request.user,
                performed_by_name=request.user.full_name or request.user.email,
                notes=f'Opening balance for {product.sku}',
            )
            from apps.finance.posting import post_inventory_adjustment_journal
            post_inventory_adjustment_journal(movement=mov, reason='Opening stock', is_opening=True)

        product = (
            Product.objects.filter(id=product.id)
            .select_related('category', 'subcategory', 'brand', 'primary_unit', 'preferred_supplier')
            .prefetch_related('unit_conversions__from_unit', 'unit_conversions__to_unit', 'variants', 'inventory_stocks')
            .get()
        )
        return Response(ProductSerializer(product).data, status=status.HTTP_201_CREATED)


class ProductDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('products.view',),
        'PATCH': ('products.update',),
        'DELETE': ('products.delete',),
    }

    def _get_product(self, tenant, product_id: str) -> Product:
        prod = (
            Product.objects.filter(id=product_id, tenant=tenant)
            .select_related('category', 'subcategory', 'brand', 'primary_unit', 'preferred_supplier')
            .prefetch_related('unit_conversions__from_unit', 'unit_conversions__to_unit', 'variants', 'inventory_stocks')
            .first()
        )
        if prod is None:
            raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
        return prod

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_retrieve',
        responses={200: ProductSerializer},
    )
    def get(self, request: Request, tenant_id: str, product_id: str) -> Response:
        prod = self._get_product(request.tenant, product_id)
        return Response(ProductSerializer(prod).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_partial_update',
        request=ProductWriteSerializer,
        responses={200: ProductSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, product_id: str) -> Response:
        prod = self._get_product(request.tenant, product_id)
        serializer = ProductWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        eff_min = data.get('min_selling_price', prod.min_selling_price)
        eff_ws = data.get('wholesale_price', prod.wholesale_price)
        if eff_min > eff_ws:
            raise AppBaseException(
                'Minimum selling price cannot exceed wholesale price.',
                code='INVALID_PRICE_FLOOR',
                status_code=400,
                field_errors={'minSellingPrice': 'Must be less than or equal to wholesalePrice.'},
            )

        if 'sku' in data:
            sku_upper = data['sku'].strip().upper()
            if Product.objects.filter(tenant=request.tenant, sku=sku_upper).exclude(id=prod.id).exists():
                raise AppBaseException(f'SKU "{sku_upper}" already exists.', code='DUPLICATE_SKU', status_code=409)
            prod.sku = sku_upper

        if 'barcode' in data:
            barcode_clean = data['barcode'].strip()
            if (
                barcode_clean
                and Product.objects.filter(tenant=request.tenant, barcode=barcode_clean).exclude(id=prod.id).exists()
            ):
                raise AppBaseException(f'Barcode "{barcode_clean}" already exists.', code='DUPLICATE_BARCODE', status_code=409)
            prod.barcode = barcode_clean

        if 'category_id' in data:
            cat = ProductCategory.objects.filter(id=data['category_id'], tenant=request.tenant).first()
            if cat is None:
                raise AppBaseException('Category not found.', code='INVALID_REFERENCE', status_code=400)
            prod.category = cat
        if 'subcategory_id' in data:
            prod.subcategory = (
                ProductCategory.objects.filter(id=data['subcategory_id'], tenant=request.tenant).first()
                if data['subcategory_id']
                else None
            )
        if 'brand_id' in data:
            prod.brand = (
                ProductBrand.objects.filter(id=data['brand_id'], tenant=request.tenant).first()
                if data['brand_id']
                else None
            )
        if 'primary_unit_id' in data:
            unit = UnitOfMeasurement.objects.filter(id=data['primary_unit_id'], tenant=request.tenant).first()
            if unit is None:
                raise AppBaseException('Primary unit not found.', code='INVALID_REFERENCE', status_code=400)
            prod.primary_unit = unit
        if 'preferred_supplier_id' in data:
            prod.preferred_supplier = (
                Supplier.objects.filter(id=data['preferred_supplier_id'], tenant=request.tenant).first()
                if data['preferred_supplier_id']
                else None
            )

        scalar_fields = (
            'name', 'description', 'image_url', 'product_type', 'status', 'tags',
            'purchase_price', 'wholesale_price', 'retail_price', 'min_selling_price', 'mrp',
            'tax_type', 'gst_rate', 'track_inventory', 'track_batch_expiry',
            'min_stock_level', 'reorder_level',
        )
        for field in scalar_fields:
            if field in data:
                val = data[field]
                setattr(prod, field, val.strip() if isinstance(val, str) else val)

        if 'variants' in data:
            _sync_product_variants(prod, data['variants'])
            prod.has_variants = bool(data.get('has_variants', True) and data['variants'])
        elif 'has_variants' in data:
            prod.has_variants = bool(data['has_variants'] and prod.variants.exists())

        if 'unit_conversions' in data:
            _sync_unit_conversions(prod, data['unit_conversions'])

        prod.save()
        ProductActivityLog.objects.create(
            tenant=request.tenant,
            product=prod,
            action='Product Updated',
            actor_name=request.user.full_name or request.user.email,
            details=f'Updated {prod.name} ({prod.sku}).',
        )
        prod = self._get_product(request.tenant, str(prod.id))
        return Response(ProductSerializer(prod).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'ProductDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, product_id: str) -> Response:
        prod = self._get_product(request.tenant, product_id)
        if prod.inventory_stocks.filter(Q(available_quantity__gt=0) | Q(reserved_quantity__gt=0)).exists():
            raise AppBaseException(
                'Transfer or adjust stock down to zero before deleting this product.',
                code='PRODUCT_HAS_STOCK',
                status_code=400,
            )
        try:
            prod.delete()
        except ProtectedError:
            raise AppBaseException(
                'Product has historical movements or order lines and cannot be deleted; mark inactive/archived instead.',
                code='PRODUCT_IN_USE',
                status_code=400,
            )
        return Response({'success': True}, status=status.HTTP_200_OK)


class ProductBulkStatusView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('products.update',)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_bulk_status',
        request=BulkProductStatusSerializer,
        responses={
            200: inline_serializer(
                'BulkProductStatusResponse',
                fields={'updated_count': drf_serializers.IntegerField()},
            )
        },
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = BulkProductStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data['product_ids']
        next_status = serializer.validated_data['status']
        updated_count = Product.objects.filter(tenant=request.tenant, id__in=ids).update(status=next_status)
        return Response({'updated_count': updated_count}, status=status.HTTP_200_OK)


class ProductSuppliersView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('products.view',)
    pagination_class = None

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_suppliers_list',
        responses={200: SupplierProductLinkSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str, product_id: str) -> Response:
        prod = Product.objects.filter(id=product_id, tenant=request.tenant).first()
        if prod is None:
            raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
        links = prod.supplier_links.select_related('supplier', 'product').all()
        return Response(SupplierProductLinkSerializer(links, many=True).data, status=status.HTTP_200_OK)


class ProductActivityView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('products.view',)
    pagination_class = None

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_products_activity_list',
        responses={200: ProductActivitySerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str, product_id: str) -> Response:
        prod = Product.objects.filter(id=product_id, tenant=request.tenant).first()
        if prod is None:
            raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
        logs = prod.activities.all()[:100]
        return Response(ProductActivitySerializer(logs, many=True).data, status=status.HTTP_200_OK)


class CategoryListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('products.view',), 'POST': ('products.create',)}
    pagination_class = None

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_categories_list',
        responses={200: ProductCategorySerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            ProductCategory.objects.filter(tenant=request.tenant)
            .select_related('parent')
            .annotate(_product_count=Count('products', distinct=True) + Count('subcategory_products', distinct=True))
        )
        return Response(ProductCategorySerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_categories_create',
        request=CategoryWriteSerializer,
        responses={201: ProductCategorySerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CategoryWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        parent = None
        if data.get('parent_id'):
            parent = ProductCategory.objects.filter(id=data['parent_id'], tenant=request.tenant).first()
            if parent is None:
                raise AppBaseException('Parent category not found.', code='CATEGORY_NOT_FOUND', status_code=400)
        name_clean = data['name'].strip()
        if ProductCategory.objects.filter(tenant=request.tenant, name__iexact=name_clean, parent=parent).exists():
            raise AppBaseException(f'Category "{name_clean}" already exists under this parent.', code='DUPLICATE_CATEGORY', status_code=409)
        cat = ProductCategory.objects.create(
            tenant=request.tenant,
            name=name_clean,
            parent=parent,
            description=data.get('description', '').strip(),
            image_url=data.get('image_url', '').strip(),
            status=data['status'],
        )
        return Response(ProductCategorySerializer(cat).data, status=status.HTTP_201_CREATED)


class CategoryDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'PATCH': ('products.update',), 'DELETE': ('products.delete',)}

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_categories_partial_update',
        request=CategoryWriteSerializer,
        responses={200: ProductCategorySerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, category_id: str) -> Response:
        cat = ProductCategory.objects.filter(id=category_id, tenant=request.tenant).select_related('parent').first()
        if cat is None:
            raise AppBaseException('Category not found.', code='CATEGORY_NOT_FOUND', status_code=404)
        serializer = CategoryWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'parent_id' in data:
            pid = data['parent_id']
            if pid is None:
                cat.parent = None
            else:
                if str(pid) == str(cat.id):
                    raise AppBaseException('Category cannot be its own parent.', code='CIRCULAR_CATEGORY', status_code=400)
                parent = ProductCategory.objects.filter(id=pid, tenant=request.tenant).first()
                if parent is None:
                    raise AppBaseException('Parent category not found.', code='CATEGORY_NOT_FOUND', status_code=400)
                cursor = parent.parent
                while cursor is not None:
                    if cursor.id == cat.id:
                        raise AppBaseException('Circular category nesting detected.', code='CIRCULAR_CATEGORY', status_code=400)
                    cursor = cursor.parent
                cat.parent = parent

        if 'name' in data:
            cat.name = data['name'].strip()
        if 'description' in data:
            cat.description = data['description'].strip()
        if 'image_url' in data:
            cat.image_url = data['image_url'].strip()
        if 'status' in data:
            cat.status = data['status']
        cat.save()
        return Response(ProductCategorySerializer(cat).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_categories_destroy',
        request=None,
        responses={200: inline_serializer('CategoryDeleteResponse', fields={'success': drf_serializers.BooleanField()})},
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, category_id: str) -> Response:
        cat = ProductCategory.objects.filter(id=category_id, tenant=request.tenant).first()
        if cat is None:
            raise AppBaseException('Category not found.', code='CATEGORY_NOT_FOUND', status_code=404)
        if cat.subcategories.exists():
            raise AppBaseException('Remove or reassign child categories before deleting.', code='CATEGORY_HAS_CHILDREN', status_code=400)
        if cat.products.exists() or cat.subcategory_products.exists():
            raise AppBaseException('Category is assigned to existing products.', code='CATEGORY_IN_USE', status_code=400)
        cat.delete()
        return Response({'success': True}, status=status.HTTP_200_OK)


class BrandListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('products.view',), 'POST': ('products.create',)}
    pagination_class = None

    @extend_schema(tags=['Products'], operation_id='tenants_brands_list', responses={200: ProductBrandSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = ProductBrand.objects.filter(tenant=request.tenant).annotate(_product_count=Count('products', distinct=True))
        return Response(ProductBrandSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_brands_create',
        request=BrandWriteSerializer,
        responses={201: ProductBrandSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = BrandWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        name_clean = data['name'].strip()
        if ProductBrand.objects.filter(tenant=request.tenant, name__iexact=name_clean).exists():
            raise AppBaseException(f'Brand "{name_clean}" already exists.', code='DUPLICATE_BRAND', status_code=409)
        brand = ProductBrand.objects.create(
            tenant=request.tenant,
            name=name_clean,
            description=data.get('description', '').strip(),
            logo_url=data.get('logo_url', '').strip(),
            status=data['status'],
        )
        return Response(ProductBrandSerializer(brand).data, status=status.HTTP_201_CREATED)


class BrandDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'PATCH': ('products.update',), 'DELETE': ('products.delete',)}

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_brands_partial_update',
        request=BrandWriteSerializer,
        responses={200: ProductBrandSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, brand_id: str) -> Response:
        brand = ProductBrand.objects.filter(id=brand_id, tenant=request.tenant).first()
        if brand is None:
            raise AppBaseException('Brand not found.', code='BRAND_NOT_FOUND', status_code=404)
        serializer = BrandWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'name' in data:
            brand.name = data['name'].strip()
        if 'description' in data:
            brand.description = data['description'].strip()
        if 'logo_url' in data:
            brand.logo_url = data['logo_url'].strip()
        if 'status' in data:
            brand.status = data['status']
        brand.save()
        return Response(ProductBrandSerializer(brand).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_brands_destroy',
        request=None,
        responses={200: inline_serializer('BrandDeleteResponse', fields={'success': drf_serializers.BooleanField()})},
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, brand_id: str) -> Response:
        brand = ProductBrand.objects.filter(id=brand_id, tenant=request.tenant).first()
        if brand is None:
            raise AppBaseException('Brand not found.', code='BRAND_NOT_FOUND', status_code=404)
        used = brand.products.count()
        if used > 0:
            raise AppBaseException(f'Cannot delete "{brand.name}": assigned to {used} product(s).', code='BRAND_IN_USE', status_code=400)
        brand.delete()
        return Response({'success': True}, status=status.HTTP_200_OK)


class UnitListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('products.view',), 'POST': ('products.create',)}
    pagination_class = None

    @extend_schema(tags=['Products'], operation_id='tenants_units_list', responses={200: UnitOfMeasurementSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = UnitOfMeasurement.objects.filter(tenant=request.tenant).select_related('base_unit')
        return Response(UnitOfMeasurementSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_units_create',
        request=UnitWriteSerializer,
        responses={201: UnitOfMeasurementSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = UnitWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        name_clean = data['name'].strip()
        if UnitOfMeasurement.objects.filter(tenant=request.tenant, name__iexact=name_clean).exists():
            raise AppBaseException(f'Unit "{name_clean}" already exists.', code='DUPLICATE_UNIT', status_code=409)
        base_unit = (
            UnitOfMeasurement.objects.filter(id=data['base_unit_id'], tenant=request.tenant).first()
            if data.get('base_unit_id')
            else None
        )
        unit = UnitOfMeasurement.objects.create(
            tenant=request.tenant,
            name=name_clean,
            short_name=data['short_name'].strip(),
            base_unit=base_unit,
            conversion_factor=data['conversion_factor'],
            is_active=data['is_active'],
        )
        return Response(UnitOfMeasurementSerializer(unit).data, status=status.HTTP_201_CREATED)


class UnitDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('products.update',)

    @extend_schema(
        tags=['Products'],
        operation_id='tenants_units_partial_update',
        request=UnitWriteSerializer,
        responses={200: UnitOfMeasurementSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, unit_id: str) -> Response:
        unit = UnitOfMeasurement.objects.filter(id=unit_id, tenant=request.tenant).select_related('base_unit').first()
        if unit is None:
            raise AppBaseException('Unit not found.', code='UNIT_NOT_FOUND', status_code=404)
        serializer = UnitWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'base_unit_id' in data:
            bid = data['base_unit_id']
            if bid is not None and str(bid) == str(unit.id):
                raise AppBaseException('A unit cannot convert to itself.', code='CIRCULAR_UNIT', status_code=400)
            unit.base_unit = UnitOfMeasurement.objects.filter(id=bid, tenant=request.tenant).first() if bid else None
        if 'name' in data:
            unit.name = data['name'].strip()
        if 'short_name' in data:
            unit.short_name = data['short_name'].strip()
        if 'conversion_factor' in data:
            unit.conversion_factor = data['conversion_factor']
        if 'is_active' in data:
            unit.is_active = data['is_active']
        unit.save()
        return Response(UnitOfMeasurementSerializer(unit).data, status=status.HTTP_200_OK)
