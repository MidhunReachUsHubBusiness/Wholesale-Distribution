from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from apps.catalog.models import Product, ProductVariant
from apps.core.services import next_document_number
from apps.warehouses.models import StorageLocation, Warehouse
from shared.exceptions import AppBaseException

from .models import (
    InventoryBatch,
    InventoryCostLayer,
    InventoryStock,
    StockMovement,
    StockTransfer,
)


def to_minor(value: Decimal | int | float | str) -> int:
    dec = Decimal(str(value or '0')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    return int(dec * 100)


def from_minor(minor: int) -> float:
    return float((Decimal(int(minor)) / Decimal('100')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def _lock_cost_layer(tenant, product: Product, variant: ProductVariant | None = None) -> InventoryCostLayer:
    qs = InventoryCostLayer.objects.select_for_update().filter(tenant=tenant, product=product)
    qs = qs.filter(variant=variant) if variant is not None else qs.filter(variant__isnull=True)
    layer = qs.first()
    if layer is not None:
        return layer

    stocks = InventoryStock.objects.filter(tenant=tenant, product=product)
    stocks = stocks.filter(variant=variant) if variant is not None else stocks.filter(variant__isnull=True)
    agg = stocks.aggregate(avail=Sum('available_quantity'), res=Sum('reserved_quantity'))
    init_qty = (agg['avail'] or Decimal('0.000')) + (agg['res'] or Decimal('0.000'))
    base_price = variant.purchase_price if variant else product.purchase_price
    unit_minor = to_minor(base_price)
    total_minor = int((init_qty * Decimal(unit_minor)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    try:
        return InventoryCostLayer.objects.create(
            tenant=tenant,
            product=product,
            variant=variant,
            total_quantity=init_qty,
            total_cost_minor=total_minor,
            unit_wac_minor=unit_minor,
        )
    except IntegrityError:
        return qs.get()


def _lock_stock_row(
    *,
    tenant,
    product: Product,
    warehouse: Warehouse,
    variant: ProductVariant | None = None,
    location: StorageLocation | None = None,
    create_if_missing: bool = False,
) -> InventoryStock | None:
    qs = InventoryStock.objects.select_for_update().filter(
        tenant=tenant,
        product=product,
        warehouse=warehouse,
    )
    qs = qs.filter(variant=variant) if variant is not None else qs.filter(variant__isnull=True)
    stock = qs.first()
    if stock is not None or not create_if_missing:
        return stock
    try:
        return InventoryStock.objects.create(
            tenant=tenant,
            product=product,
            variant=variant,
            warehouse=warehouse,
            location=location,
        )
    except IntegrityError:
        return qs.get()


def get_unit_wac_minor(tenant, product: Product, variant: ProductVariant | None = None) -> int:
    qs = InventoryCostLayer.objects.filter(tenant=tenant, product=product)
    qs = qs.filter(variant=variant) if variant is not None else qs.filter(variant__isnull=True)
    layer = qs.first()
    if layer is not None and layer.unit_wac_minor > 0:
        return int(layer.unit_wac_minor)
    base_price = variant.purchase_price if variant else product.purchase_price
    return to_minor(base_price)


@transaction.atomic
def receive_stock(
    *,
    tenant,
    product: Product,
    warehouse: Warehouse,
    quantity: Decimal,
    unit_cost_minor: int,
    reference_number: str,
    movement_type: str = StockMovement.MovementType.STOCK_IN,
    variant: ProductVariant | None = None,
    location: StorageLocation | None = None,
    performed_by=None,
    performed_by_name: str = 'System',
    notes: str = '',
) -> tuple[InventoryStock, StockMovement]:
    if quantity <= Decimal('0.000'):
        raise AppBaseException('Receipt quantity must be greater than zero.', code='INVALID_QUANTITY', status_code=400)

    layer = _lock_cost_layer(tenant, product, variant)
    stock = _lock_stock_row(
        tenant=tenant,
        product=product,
        warehouse=warehouse,
        variant=variant,
        location=location,
        create_if_missing=True,
    )

    added_cost_minor = int((Decimal(str(quantity)) * Decimal(unit_cost_minor)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    new_layer_qty = layer.total_quantity + quantity
    new_layer_cost = layer.total_cost_minor + added_cost_minor
    if new_layer_qty > Decimal('0.000'):
        layer.unit_wac_minor = int(
            (Decimal(new_layer_cost) / new_layer_qty).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
        )
    else:
        layer.unit_wac_minor = unit_cost_minor
    layer.total_quantity = new_layer_qty
    layer.total_cost_minor = new_layer_cost
    layer.save(update_fields=['total_quantity', 'total_cost_minor', 'unit_wac_minor', 'updated_at'])

    stock.available_quantity += quantity
    if location is not None:
        stock.location = location
    stock.save(update_fields=['available_quantity', 'location', 'updated_at'])

    qty_after = stock.available_quantity + stock.reserved_quantity + stock.damaged_quantity
    movement = StockMovement.objects.create(
        tenant=tenant,
        reference_number=reference_number,
        product=product,
        variant=variant,
        warehouse=warehouse,
        location=location or stock.location,
        movement_type=movement_type,
        quantity_delta=quantity,
        quantity_after=qty_after,
        unit_cost_minor=unit_cost_minor,
        total_cost_minor=added_cost_minor,
        performed_by=performed_by,
        performed_by_name=performed_by_name,
        notes=notes,
    )
    return stock, movement


@transaction.atomic
def issue_physical_stock(
    *,
    tenant,
    product: Product,
    warehouse: Warehouse,
    quantity: Decimal,
    reference_number: str,
    movement_type: str = StockMovement.MovementType.STOCK_OUT,
    from_reserved: bool = False,
    variant: ProductVariant | None = None,
    location: StorageLocation | None = None,
    performed_by=None,
    performed_by_name: str = 'System',
    notes: str = '',
) -> tuple[InventoryStock, StockMovement, int]:
    """Consumes physical units cleanly at perpetual WAC and returns `(stock, movement, cogs_minor)`."""
    if quantity <= Decimal('0.000'):
        raise AppBaseException('Issue quantity must be greater than zero.', code='INVALID_QUANTITY', status_code=400)

    layer = _lock_cost_layer(tenant, product, variant)
    stock = _lock_stock_row(
        tenant=tenant,
        product=product,
        warehouse=warehouse,
        variant=variant,
        create_if_missing=False,
    )
    if stock is None:
        raise AppBaseException(
            f'No stock record found for {product.sku} in {warehouse.name}.',
            code='INSUFFICIENT_STOCK',
            status_code=400,
        )

    if from_reserved:
        if stock.reserved_quantity < quantity:
            raise AppBaseException(
                f'Reserved stock ({stock.reserved_quantity}) is less than requested dispatch ({quantity}).',
                code='INSUFFICIENT_RESERVED_STOCK',
                status_code=400,
            )
        stock.reserved_quantity -= quantity
    else:
        if stock.available_quantity < quantity:
            raise AppBaseException(
                f'Available stock ({stock.available_quantity}) is less than requested quantity ({quantity}).',
                code='INSUFFICIENT_AVAILABLE_STOCK',
                status_code=400,
            )
        stock.available_quantity -= quantity

    unit_wac = int(layer.unit_wac_minor)
    cogs_minor = int((quantity * Decimal(unit_wac)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    layer.total_quantity = max(Decimal('0.000'), layer.total_quantity - quantity)
    layer.total_cost_minor = max(0, layer.total_cost_minor - cogs_minor)
    layer.save(update_fields=['total_quantity', 'total_cost_minor', 'updated_at'])
    stock.save(update_fields=['available_quantity', 'reserved_quantity', 'updated_at'])

    qty_after = stock.available_quantity + stock.reserved_quantity + stock.damaged_quantity
    movement = StockMovement.objects.create(
        tenant=tenant,
        reference_number=reference_number,
        product=product,
        variant=variant,
        warehouse=warehouse,
        location=location or stock.location,
        movement_type=movement_type,
        quantity_delta=-quantity,
        quantity_after=qty_after,
        unit_cost_minor=unit_wac,
        total_cost_minor=cogs_minor,
        performed_by=performed_by,
        performed_by_name=performed_by_name,
        notes=notes,
    )
    if product.track_inventory and product.reorder_level > 0 and stock.available_quantity <= Decimal(str(product.reorder_level)):
        from apps.automation.services import emit_domain_event
        emit_domain_event(
            tenant=tenant,
            event_type='inventory.low_stock',
            entity_type='inventory_stock',
            entity_id=f'{product.id}:{warehouse.id}',
            entity_number=product.sku,
            actor_user_id=str(performed_by.id) if performed_by else '',
            actor_name=performed_by_name,
            payload={
                'productId': str(product.id),
                'warehouseId': str(warehouse.id),
                'warehouseName': warehouse.name,
                'availableQuantity': float(stock.available_quantity),
                'reorderLevel': float(product.reorder_level),
                'summary': f'{product.name} ({product.sku}) hit {stock.available_quantity} units (reorder {product.reorder_level}).',
            },
        )
    return stock, movement, cogs_minor


@transaction.atomic
def reserve_stock(
    *,
    tenant,
    product: Product,
    warehouse: Warehouse,
    quantity: Decimal,
    variant: ProductVariant | None = None,
) -> InventoryStock:
    stock = _lock_stock_row(tenant=tenant, product=product, warehouse=warehouse, variant=variant)
    if stock is None or stock.available_quantity < quantity:
        avail = stock.available_quantity if stock else Decimal('0.000')
        raise AppBaseException(
            f'Insufficient available stock for {product.sku} in {warehouse.name} (Available: {avail}, Requested: {quantity}).',
            code='INSUFFICIENT_AVAILABLE_STOCK',
            status_code=400,
        )
    stock.available_quantity -= quantity
    stock.reserved_quantity += quantity
    stock.save(update_fields=['available_quantity', 'reserved_quantity', 'updated_at'])
    return stock


@transaction.atomic
def release_reservation(
    *,
    tenant,
    product: Product,
    warehouse: Warehouse,
    quantity: Decimal,
    variant: ProductVariant | None = None,
) -> InventoryStock | None:
    stock = _lock_stock_row(tenant=tenant, product=product, warehouse=warehouse, variant=variant)
    if stock is None or quantity <= Decimal('0.000'):
        return stock
    release_qty = min(stock.reserved_quantity, quantity)
    stock.reserved_quantity -= release_qty
    stock.available_quantity += release_qty
    stock.save(update_fields=['available_quantity', 'reserved_quantity', 'updated_at'])
    return stock


@transaction.atomic
def apply_stock_adjustment(
    *,
    tenant,
    user,
    product: Product,
    warehouse: Warehouse,
    counted_physical_quantity: Decimal,
    reason: str,
    damaged_delta: Decimal = Decimal('0.000'),
    variant: ProductVariant | None = None,
    location: StorageLocation | None = None,
    notes: str = '',
) -> tuple[InventoryStock, StockMovement]:
    if product.status != Product.Status.ACTIVE:
        raise AppBaseException(
            'Inactive or archived products cannot be adjusted in inventory.',
            code='INACTIVE_PRODUCT',
            status_code=400,
        )
    if counted_physical_quantity < Decimal('0.000'):
        raise AppBaseException(
            'Counted stock quantity cannot be negative.',
            code='NEGATIVE_STOCK_DISALLOWED',
            status_code=400,
        )

    layer = _lock_cost_layer(tenant, product, variant)
    stock = _lock_stock_row(
        tenant=tenant,
        product=product,
        warehouse=warehouse,
        variant=variant,
        location=location,
        create_if_missing=True,
    )
    previous_available = stock.available_quantity
    delta = counted_physical_quantity - previous_available

    stock.available_quantity = counted_physical_quantity
    if damaged_delta != Decimal('0.000'):
        stock.damaged_quantity = max(Decimal('0.000'), stock.damaged_quantity + damaged_delta)
    if location is not None:
        stock.location = location
    stock.save(update_fields=['available_quantity', 'damaged_quantity', 'location', 'updated_at'])

    unit_wac = int(layer.unit_wac_minor)
    delta_cost_minor = int((abs(delta) * Decimal(unit_wac)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    if delta >= Decimal('0.000'):
        layer.total_quantity += delta
        layer.total_cost_minor += delta_cost_minor
    else:
        layer.total_quantity = max(Decimal('0.000'), layer.total_quantity - abs(delta))
        layer.total_cost_minor = max(0, layer.total_cost_minor - delta_cost_minor)
    layer.save(update_fields=['total_quantity', 'total_cost_minor', 'updated_at'])

    ref_num = next_document_number(tenant, 'ADJ')
    movement_type = (
        StockMovement.MovementType.DAMAGE
        if reason == 'Damaged goods'
        else StockMovement.MovementType.ADJUSTMENT
    )
    qty_after = stock.available_quantity + stock.reserved_quantity + stock.damaged_quantity
    movement = StockMovement.objects.create(
        tenant=tenant,
        reference_number=ref_num,
        product=product,
        variant=variant,
        warehouse=warehouse,
        location=location or stock.location,
        movement_type=movement_type,
        quantity_delta=delta,
        quantity_after=qty_after,
        unit_cost_minor=unit_wac,
        total_cost_minor=delta_cost_minor,
        performed_by=user,
        performed_by_name=user.full_name or user.email,
        notes=f'{reason}{f" — {notes}" if notes else ""}',
    )
    from apps.finance.posting import post_inventory_adjustment_journal
    post_inventory_adjustment_journal(movement=movement, reason=reason, is_opening=False)
    if product.track_inventory and product.reorder_level > 0 and stock.available_quantity <= Decimal(str(product.reorder_level)):
        from apps.automation.services import emit_domain_event
        emit_domain_event(
            tenant=tenant,
            event_type='inventory.low_stock',
            entity_type='inventory_stock',
            entity_id=f'{product.id}:{warehouse.id}',
            entity_number=product.sku,
            actor_user_id=str(user.id) if user else '',
            actor_name=user.full_name or user.email,
            payload={
                'productId': str(product.id),
                'warehouseId': str(warehouse.id),
                'warehouseName': warehouse.name,
                'availableQuantity': float(stock.available_quantity),
                'reorderLevel': float(product.reorder_level),
                'summary': f'{product.name} ({product.sku}) adjusted to {stock.available_quantity} units (reorder {product.reorder_level}).',
            },
        )
    return stock, movement


@transaction.atomic
def execute_transfer_transition(
    *,
    transfer: StockTransfer,
    next_status: str,
    user,
) -> StockTransfer:
    transfer = StockTransfer.objects.select_for_update().get(id=transfer.id)
    if transfer.status in (StockTransfer.Status.COMPLETED, StockTransfer.Status.CANCELLED):
        raise AppBaseException(
            f'Transfer "{transfer.transfer_number}" is already {transfer.status}.',
            code='INVALID_TRANSFER_TRANSITION',
            status_code=400,
        )

    if next_status == StockTransfer.Status.APPROVED:
        transfer.approved_by_name = user.full_name or user.email
    elif next_status == StockTransfer.Status.COMPLETED:
        wh_ids = sorted([str(transfer.source_warehouse_id), str(transfer.destination_warehouse_id)])
        stocks_map: dict[str, InventoryStock] = {}
        for wh_id in wh_ids:
            wh = transfer.source_warehouse if str(transfer.source_warehouse_id) == wh_id else transfer.destination_warehouse
            row = _lock_stock_row(
                tenant=transfer.tenant,
                product=transfer.product,
                warehouse=wh,
                variant=transfer.variant,
                location=transfer.destination_location if wh.id == transfer.destination_warehouse_id else transfer.source_location,
                create_if_missing=(wh.id == transfer.destination_warehouse_id),
            )
            if row is not None:
                stocks_map[wh_id] = row

        src_stock = stocks_map.get(str(transfer.source_warehouse_id))
        dst_stock = stocks_map[str(transfer.destination_warehouse_id)]
        if src_stock is None or src_stock.available_quantity < transfer.quantity:
            avail = src_stock.available_quantity if src_stock else Decimal('0.000')
            raise AppBaseException(
                f'Insufficient available stock ({avail}) in {transfer.source_warehouse.name} to complete transfer.',
                code='INSUFFICIENT_SOURCE_STOCK',
                status_code=400,
            )

        unit_wac = get_unit_wac_minor(transfer.tenant, transfer.product, transfer.variant)
        total_minor = int((transfer.quantity * Decimal(unit_wac)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))

        src_stock.available_quantity -= transfer.quantity
        src_stock.save(update_fields=['available_quantity', 'updated_at'])

        dst_stock.available_quantity += transfer.quantity
        if transfer.destination_location is not None:
            dst_stock.location = transfer.destination_location
        dst_stock.save(update_fields=['available_quantity', 'location', 'updated_at'])

        actor_name = user.full_name or user.email
        StockMovement.objects.create(
            tenant=transfer.tenant,
            reference_number=transfer.transfer_number,
            product=transfer.product,
            variant=transfer.variant,
            warehouse=transfer.source_warehouse,
            location=transfer.source_location,
            movement_type=StockMovement.MovementType.TRANSFER_OUT,
            quantity_delta=-transfer.quantity,
            quantity_after=src_stock.available_quantity + src_stock.reserved_quantity + src_stock.damaged_quantity,
            unit_cost_minor=unit_wac,
            total_cost_minor=total_minor,
            performed_by=user,
            performed_by_name=actor_name,
            notes=f'Dispatched to {transfer.destination_warehouse.name} ({transfer.transfer_number}).',
        )
        StockMovement.objects.create(
            tenant=transfer.tenant,
            reference_number=transfer.transfer_number,
            product=transfer.product,
            variant=transfer.variant,
            warehouse=transfer.destination_warehouse,
            location=transfer.destination_location,
            movement_type=StockMovement.MovementType.TRANSFER_IN,
            quantity_delta=transfer.quantity,
            quantity_after=dst_stock.available_quantity + dst_stock.reserved_quantity + dst_stock.damaged_quantity,
            unit_cost_minor=unit_wac,
            total_cost_minor=total_minor,
            performed_by=user,
            performed_by_name=actor_name,
            notes=f'Received from {transfer.source_warehouse.name} ({transfer.transfer_number}).',
        )
        transfer.completed_at = timezone.now()
        if not transfer.approved_by_name:
            transfer.approved_by_name = actor_name

    transfer.status = next_status
    transfer.save()
    return transfer


def compute_batch_status(batch: InventoryBatch, warning_threshold_days: int = 30) -> str:
    if batch.quantity <= Decimal('0.000'):
        return 'depleted'
    if not batch.expiry_date:
        return 'active'
    today = timezone.localdate()
    diff_days = (batch.expiry_date - today).days
    if diff_days < 0:
        return 'expired'
    if diff_days <= warning_threshold_days:
        return 'expiring_soon'
    return 'active'
