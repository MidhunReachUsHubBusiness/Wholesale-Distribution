from decimal import Decimal

from rest_framework import serializers

from .models import (
    InventoryBatch,
    InventoryStock,
    LowStockRequisitionRecord,
    StockMovement,
    StockTransfer,
)
from .services import compute_batch_status, from_minor, get_unit_wac_minor

ADJUSTMENT_REASONS = [
    ('Physical stock correction', 'Physical stock correction'),
    ('Damaged goods', 'Damaged goods'),
    ('Missing goods', 'Missing goods'),
    ('Data correction', 'Data correction'),
    ('Other', 'Other'),
]


class InventoryStockViewSerializer(serializers.ModelSerializer):
    available_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    reserved_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    damaged_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    product_name = serializers.CharField(source='product.name', read_only=True)
    sku = serializers.SerializerMethodField()
    variant_name = serializers.SerializerMethodField()
    category_id = serializers.UUIDField(source='product.category_id', read_only=True)
    category_name = serializers.CharField(source='product.category.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    location_path = serializers.SerializerMethodField()
    unit_short_name = serializers.CharField(source='product.primary_unit.short_name', read_only=True)
    reorder_level = serializers.DecimalField(source='product.reorder_level', max_digits=14, decimal_places=3, coerce_to_string=False)
    min_stock_level = serializers.DecimalField(source='product.min_stock_level', max_digits=14, decimal_places=3, coerce_to_string=False)

    unit_cost = serializers.SerializerMethodField()
    sellable_quantity = serializers.SerializerMethodField()
    total_quantity = serializers.SerializerMethodField()
    valuation_method = serializers.SerializerMethodField()
    valuation_note = serializers.SerializerMethodField()
    stock_value = serializers.SerializerMethodField()
    stock_status = serializers.SerializerMethodField()

    class Meta:
        model = InventoryStock
        fields = (
            'id',
            'tenant_id',
            'product_id',
            'variant_id',
            'warehouse_id',
            'location_id',
            'available_quantity',
            'reserved_quantity',
            'damaged_quantity',
            'updated_at',
            'product_name',
            'sku',
            'variant_name',
            'category_id',
            'category_name',
            'warehouse_name',
            'location_path',
            'unit_short_name',
            'reorder_level',
            'min_stock_level',
            'unit_cost',
            'sellable_quantity',
            'total_quantity',
            'valuation_method',
            'valuation_note',
            'stock_value',
            'stock_status',
        )

    def _wac_map(self) -> dict:
        return self.context.get('wac_map', {})

    def _unit_minor(self, obj: InventoryStock) -> int:
        key = (obj.product_id, obj.variant_id)
        if key in self._wac_map():
            return self._wac_map()[key]
        return get_unit_wac_minor(obj.tenant, obj.product, obj.variant)

    def get_sku(self, obj: InventoryStock) -> str:
        return obj.variant.sku if obj.variant else obj.product.sku

    def get_variant_name(self, obj: InventoryStock) -> str | None:
        return obj.variant.name if obj.variant else None

    def get_location_path(self, obj: InventoryStock) -> str | None:
        return obj.location.full_path if obj.location else None

    def get_unit_cost(self, obj: InventoryStock) -> float:
        return from_minor(self._unit_minor(obj))

    def get_sellable_quantity(self, obj: InventoryStock) -> float:
        return float(obj.available_quantity + obj.reserved_quantity)

    def get_total_quantity(self, obj: InventoryStock) -> float:
        return float(obj.available_quantity + obj.reserved_quantity + obj.damaged_quantity)

    def get_valuation_method(self, obj: InventoryStock) -> str:
        return 'WAC'

    def get_valuation_note(self, obj: InventoryStock) -> str:
        return 'Perpetual WAC across Available + Reserved physical units; initial pre-go-live stock uses baseline unit cost.'

    def get_stock_value(self, obj: InventoryStock) -> float:
        sellable = obj.available_quantity + obj.reserved_quantity
        minor = self._unit_minor(obj)
        return round(float(sellable * Decimal(minor) / Decimal('100')), 2)

    def get_stock_status(self, obj: InventoryStock) -> str:
        if obj.available_quantity <= Decimal('0.000'):
            return 'out_of_stock'
        if obj.available_quantity <= obj.product.reorder_level:
            return 'low_stock'
        return 'in_stock'


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    sku = serializers.SerializerMethodField()
    variant_name = serializers.SerializerMethodField()
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    location_path = serializers.SerializerMethodField()
    quantity_delta = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    quantity_after = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = StockMovement
        fields = (
            'id',
            'tenant_id',
            'reference_number',
            'product_id',
            'product_name',
            'sku',
            'variant_id',
            'variant_name',
            'warehouse_id',
            'warehouse_name',
            'location_id',
            'location_path',
            'movement_type',
            'quantity_delta',
            'quantity_after',
            'performed_by_name',
            'notes',
            'created_at',
        )

    def get_sku(self, obj: StockMovement) -> str:
        return obj.variant.sku if obj.variant else obj.product.sku

    def get_variant_name(self, obj: StockMovement) -> str | None:
        return obj.variant.name if obj.variant else None

    def get_location_path(self, obj: StockMovement) -> str | None:
        return obj.location.full_path if obj.location else None


class CreateStockAdjustmentSerializer(serializers.Serializer):
    warehouse_id = serializers.UUIDField()
    location_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    counted_physical_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))
    damaged_delta = serializers.DecimalField(
        max_digits=14, decimal_places=3, required=False, default=Decimal('0.000')
    )
    reason = serializers.ChoiceField(choices=ADJUSTMENT_REASONS)
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class StockTransferSerializer(serializers.ModelSerializer):
    source_warehouse_name = serializers.CharField(source='source_warehouse.name', read_only=True)
    destination_warehouse_name = serializers.CharField(source='destination_warehouse.name', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    sku = serializers.SerializerMethodField()
    variant_name = serializers.SerializerMethodField()
    source_location_path = serializers.SerializerMethodField()
    destination_location_path = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = StockTransfer
        fields = (
            'id',
            'tenant_id',
            'transfer_number',
            'source_warehouse_id',
            'source_warehouse_name',
            'destination_warehouse_id',
            'destination_warehouse_name',
            'product_id',
            'product_name',
            'sku',
            'variant_id',
            'variant_name',
            'source_location_id',
            'source_location_path',
            'destination_location_id',
            'destination_location_path',
            'quantity',
            'status',
            'notes',
            'created_by_name',
            'approved_by_name',
            'completed_at',
            'created_at',
            'updated_at',
        )

    def get_sku(self, obj: StockTransfer) -> str:
        return obj.variant.sku if obj.variant else obj.product.sku

    def get_variant_name(self, obj: StockTransfer) -> str | None:
        return obj.variant.name if obj.variant else None

    def get_source_location_path(self, obj: StockTransfer) -> str | None:
        return obj.source_location.full_path if obj.source_location else None

    def get_destination_location_path(self, obj: StockTransfer) -> str | None:
        return obj.destination_location.full_path if obj.destination_location else None


class CreateStockTransferSerializer(serializers.Serializer):
    source_warehouse_id = serializers.UUIDField()
    destination_warehouse_id = serializers.UUIDField()
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    source_location_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    destination_location_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    initial_status = serializers.ChoiceField(
        choices=[('draft', 'Draft'), ('pending', 'Pending')],
        default='pending',
    )


class UpdateTransferStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=StockTransfer.Status.choices)


class InventoryBatchSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    sku = serializers.CharField(source='product.sku', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    location_path = serializers.SerializerMethodField()
    supplier_name = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    status = serializers.SerializerMethodField()

    class Meta:
        model = InventoryBatch
        fields = (
            'id',
            'tenant_id',
            'product_id',
            'product_name',
            'sku',
            'batch_number',
            'warehouse_id',
            'warehouse_name',
            'location_id',
            'location_path',
            'manufacturing_date',
            'expiry_date',
            'quantity',
            'supplier_id',
            'supplier_name',
            'allocation_strategy',
            'status',
            'created_at',
        )

    def get_location_path(self, obj: InventoryBatch) -> str | None:
        return obj.location.full_path if obj.location else None

    def get_supplier_name(self, obj: InventoryBatch) -> str | None:
        return obj.supplier.name if obj.supplier else None

    def get_status(self, obj: InventoryBatch) -> str:
        threshold = int(self.context.get('warning_threshold_days', 30))
        return compute_batch_status(obj, threshold)


class CreateBatchSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    batch_number = serializers.CharField(max_length=80)
    warehouse_id = serializers.UUIDField()
    location_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    manufacturing_date = serializers.DateField(required=False, allow_null=True, default=None)
    expiry_date = serializers.DateField(required=False, allow_null=True, default=None)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))
    supplier_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    allocation_strategy = serializers.ChoiceField(
        choices=InventoryBatch.AllocationStrategy.choices,
        default=InventoryBatch.AllocationStrategy.FEFO,
    )


class LowStockRequisitionSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    sku = serializers.CharField(source='product.sku', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    preferred_supplier_name = serializers.SerializerMethodField()
    requested_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = LowStockRequisitionRecord
        fields = (
            'id',
            'tenant_id',
            'requisition_number',
            'product_id',
            'product_name',
            'sku',
            'warehouse_id',
            'warehouse_name',
            'requested_quantity',
            'preferred_supplier_id',
            'preferred_supplier_name',
            'notes',
            'status',
            'created_by_name',
            'created_at',
        )

    def get_preferred_supplier_name(self, obj: LowStockRequisitionRecord) -> str | None:
        return obj.preferred_supplier.name if obj.preferred_supplier else None


class CreateLowStockRequisitionSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    warehouse_id = serializers.UUIDField()
    requested_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    notes = serializers.CharField(required=False, allow_blank=True, default='')
