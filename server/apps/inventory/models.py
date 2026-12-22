from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import Q

from shared.utilities.models import TimeStampedModel


class InventoryStock(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='inventory_stocks',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.CASCADE,
        related_name='inventory_stocks',
    )
    variant = models.ForeignKey(
        'catalog.ProductVariant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='inventory_stocks',
    )
    warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.CASCADE,
        related_name='inventory_stocks',
    )
    location = models.ForeignKey(
        'warehouses.StorageLocation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='inventory_stocks',
    )
    available_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=Decimal('0.000'),
    )
    reserved_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=Decimal('0.000'),
    )
    damaged_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=Decimal('0.000'),
    )

    class Meta:
        db_table = 'inventory_stock'
        ordering = ('product__name', 'warehouse__name')
        constraints = [
            models.CheckConstraint(
                condition=Q(available_quantity__gte=Decimal('0.000')),
                name='chk_inv_stock_available_nonneg',
            ),
            models.CheckConstraint(
                condition=Q(reserved_quantity__gte=Decimal('0.000')),
                name='chk_inv_stock_reserved_nonneg',
            ),
            models.CheckConstraint(
                condition=Q(damaged_quantity__gte=Decimal('0.000')),
                name='chk_inv_stock_damaged_nonneg',
            ),
            models.UniqueConstraint(
                fields=['tenant', 'product', 'warehouse'],
                condition=Q(variant__isnull=True),
                name='uq_inv_stock_tenant_prod_wh_novariant',
            ),
            models.UniqueConstraint(
                fields=['tenant', 'product', 'variant', 'warehouse'],
                condition=Q(variant__isnull=False),
                name='uq_inv_stock_tenant_prod_var_wh',
            ),
        ]


class InventoryCostLayer(TimeStampedModel):
    """Perpetual Weighted Average Cost (WAC) layer stored in minor currency units."""

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='inventory_cost_layers',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.CASCADE,
        related_name='cost_layers',
    )
    variant = models.ForeignKey(
        'catalog.ProductVariant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='cost_layers',
    )
    total_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=Decimal('0.000'),
    )
    total_cost_minor = models.BigIntegerField(default=0)
    unit_wac_minor = models.BigIntegerField(default=0)
    valuation_note = models.CharField(
        max_length=255,
        default='Perpetual WAC across Available + Reserved physical units.',
    )

    class Meta:
        db_table = 'inventory_cost_layer'
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'product'],
                condition=Q(variant__isnull=True),
                name='uq_inv_cost_layer_tenant_prod_novariant',
            ),
            models.UniqueConstraint(
                fields=['tenant', 'product', 'variant'],
                condition=Q(variant__isnull=False),
                name='uq_inv_cost_layer_tenant_prod_var',
            ),
        ]


class StockMovement(TimeStampedModel):
    class MovementType(models.TextChoices):
        OPENING_STOCK = 'Opening Stock', 'Opening Stock'
        STOCK_IN = 'Stock In', 'Stock In'
        STOCK_OUT = 'Stock Out', 'Stock Out'
        ADJUSTMENT = 'Adjustment', 'Adjustment'
        TRANSFER_IN = 'Transfer In', 'Transfer In'
        TRANSFER_OUT = 'Transfer Out', 'Transfer Out'
        RETURN = 'Return', 'Return'
        DAMAGE = 'Damage', 'Damage'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='stock_movements',
    )
    reference_number = models.CharField(max_length=64, db_index=True)
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.PROTECT,
        related_name='stock_movements',
    )
    variant = models.ForeignKey(
        'catalog.ProductVariant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_movements',
    )
    warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.PROTECT,
        related_name='stock_movements',
    )
    location = models.ForeignKey(
        'warehouses.StorageLocation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_movements',
    )
    movement_type = models.CharField(
        max_length=24,
        choices=MovementType.choices,
        db_index=True,
    )
    quantity_delta = models.DecimalField(max_digits=14, decimal_places=3)
    quantity_after = models.DecimalField(max_digits=14, decimal_places=3)
    unit_cost_minor = models.BigIntegerField(default=0)
    total_cost_minor = models.BigIntegerField(default=0)
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_movements',
    )
    performed_by_name = models.CharField(max_length=160)
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'inventory_stock_movement'
        ordering = ('-created_at',)
        indexes = [
            models.Index(fields=['tenant', '-created_at'], name='idx_inv_mov_tenant_dt'),
        ]


class StockTransfer(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING = 'pending', 'Pending'
        APPROVED = 'approved', 'Approved'
        IN_TRANSIT = 'in_transit', 'In Transit'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='stock_transfers',
    )
    transfer_number = models.CharField(max_length=64)
    source_warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.PROTECT,
        related_name='outgoing_transfers',
    )
    destination_warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.PROTECT,
        related_name='incoming_transfers',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.PROTECT,
        related_name='stock_transfers',
    )
    variant = models.ForeignKey(
        'catalog.ProductVariant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_transfers',
    )
    source_location = models.ForeignKey(
        'warehouses.StorageLocation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='outgoing_transfers',
    )
    destination_location = models.ForeignKey(
        'warehouses.StorageLocation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='incoming_transfers',
    )
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'inventory_stock_transfer'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'transfer_number'],
                name='uq_inv_transfer_tenant_num',
            ),
        ]


class InventoryBatch(TimeStampedModel):
    class AllocationStrategy(models.TextChoices):
        FIFO = 'FIFO', 'FIFO'
        FEFO = 'FEFO', 'FEFO'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='inventory_batches',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.CASCADE,
        related_name='batches',
    )
    batch_number = models.CharField(max_length=80)
    warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.CASCADE,
        related_name='batches',
    )
    location = models.ForeignKey(
        'warehouses.StorageLocation',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='batches',
    )
    manufacturing_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    supplier = models.ForeignKey(
        'suppliers.Supplier',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='batches',
    )
    allocation_strategy = models.CharField(
        max_length=8,
        choices=AllocationStrategy.choices,
        default=AllocationStrategy.FEFO,
    )

    class Meta:
        db_table = 'inventory_batch'
        ordering = ('expiry_date', 'batch_number')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'product', 'warehouse', 'batch_number'],
                name='uq_inv_batch_tenant_prod_wh_num',
            ),
        ]


class LowStockRequisitionRecord(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT_MOCK = 'draft_mock', 'Draft Requisition'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='low_stock_requisitions',
    )
    requisition_number = models.CharField(max_length=64)
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.PROTECT,
        related_name='low_stock_requisitions',
    )
    warehouse = models.ForeignKey(
        'warehouses.Warehouse',
        on_delete=models.PROTECT,
        related_name='low_stock_requisitions',
    )
    requested_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    preferred_supplier = models.ForeignKey(
        'suppliers.Supplier',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='low_stock_requisitions',
    )
    notes = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.DRAFT_MOCK,
    )
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'inventory_low_stock_requisition'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'requisition_number'],
                name='uq_inv_low_stock_req_tenant_num',
            ),
        ]
