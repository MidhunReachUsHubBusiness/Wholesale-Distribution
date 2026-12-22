from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class SalesQuotation(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        SENT = 'sent', 'Sent'
        VIEWED = 'viewed', 'Viewed'
        ACCEPTED = 'accepted', 'Accepted'
        REJECTED = 'rejected', 'Rejected'
        EXPIRED = 'expired', 'Expired'
        CONVERTED = 'converted', 'Converted'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='sales_quotations')
    quotation_number = models.CharField(max_length=64)
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='sales_quotations')
    pricing_level = models.CharField(max_length=24, default='Wholesale')
    quotation_date = models.DateField(default=timezone.localdate)
    expiry_date = models.DateField()
    billing_address = models.JSONField(default=dict)
    shipping_address = models.JSONField(default=dict)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT, related_name='sales_quotations')
    supply_type = models.CharField(max_length=16, default='intra_state')
    pricing_mode = models.CharField(max_length=16, default='exclusive')

    subtotal = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    item_discounts = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    order_discount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    additional_charges = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    converted_order_id = models.UUIDField(null=True, blank=True)
    converted_order_number = models.CharField(max_length=64, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    terms_and_conditions = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'sales_quotation'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'quotation_number'], name='uq_sales_quot_tenant_num'),
        ]


class SalesQuotationItem(TimeStampedModel):
    quotation = models.ForeignKey(SalesQuotation, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    hsn_code = models.CharField(max_length=32, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=18, decimal_places=2)
    min_selling_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    discount_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    gst_rate = models.PositiveSmallIntegerField(default=18)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    price_overridden = models.BooleanField(default=False)

    class Meta:
        db_table = 'sales_quotation_item'


class SalesOrder(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING_APPROVAL = 'pending_approval', 'Pending Approval'
        CONFIRMED = 'confirmed', 'Confirmed'
        PICKING = 'picking', 'Picking'
        PACKING = 'packing', 'Packing'
        READY_FOR_DISPATCH = 'ready_for_dispatch', 'Ready for Dispatch'
        PARTIALLY_DISPATCHED = 'partially_dispatched', 'Partially Dispatched'
        DISPATCHED = 'dispatched', 'Dispatched'
        DELIVERED = 'delivered', 'Delivered'
        CANCELLED = 'cancelled', 'Cancelled'

    class PaymentStatus(models.TextChoices):
        UNPAID = 'unpaid', 'Unpaid'
        PARTIALLY_PAID = 'partially_paid', 'Partially Paid'
        PAID = 'paid', 'Paid'

    class FulfilmentStatus(models.TextChoices):
        UNFULFILLED = 'unfulfilled', 'Unfulfilled'
        RESERVED = 'reserved', 'Reserved'
        PICKING = 'picking', 'Picking'
        PACKED = 'packed', 'Packed'
        PARTIALLY_DISPATCHED = 'partially_dispatched', 'Partially Dispatched'
        DISPATCHED = 'dispatched', 'Dispatched'
        DELIVERED = 'delivered', 'Delivered'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='sales_orders')
    order_number = models.CharField(max_length=64)
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='sales_orders')
    pricing_level = models.CharField(max_length=24, default='Wholesale')
    customer_credit_limit = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    customer_outstanding_at_order = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    billing_address = models.JSONField(default=dict)
    shipping_address = models.JSONField(default=dict)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT, related_name='sales_orders')
    order_date = models.DateField(default=timezone.localdate)
    expected_delivery_date = models.DateField(null=True, blank=True)
    sales_executive = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    sales_executive_name = models.CharField(max_length=160)
    customer_reference = models.CharField(max_length=100, blank=True, default='')
    payment_terms = models.CharField(max_length=40, default='30 days')
    supply_type = models.CharField(max_length=16, default='intra_state')
    pricing_mode = models.CharField(max_length=16, default='exclusive')

    subtotal = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    item_discounts = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    order_discount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    additional_charges = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    total_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    reserved_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    picked_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    packed_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    dispatched_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    invoiced_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    payment_status = models.CharField(max_length=24, choices=PaymentStatus.choices, default=PaymentStatus.UNPAID)
    fulfilment_status = models.CharField(max_length=24, choices=FulfilmentStatus.choices, default=FulfilmentStatus.UNFULFILLED)
    credit_limit_warning = models.TextField(blank=True, default='')
    credit_override_approved = models.BooleanField(default=False)
    credit_override_by_name = models.CharField(max_length=160, blank=True, default='')
    stock_reserved = models.BooleanField(default=False)
    shortage_count = models.PositiveIntegerField(default=0)
    quotation = models.ForeignKey(SalesQuotation, on_delete=models.SET_NULL, null=True, blank=True)
    is_replacement_order = models.BooleanField(default=False)
    source_return_id = models.UUIDField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    timeline = models.JSONField(default=list, blank=True)
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'sales_order'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'order_number'], name='uq_sales_order_tenant_num'),
        ]


class SalesOrderItem(TimeStampedModel):
    sales_order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    hsn_code = models.CharField(max_length=32, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=18, decimal_places=2)
    min_selling_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    discount_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    gst_rate = models.PositiveSmallIntegerField(default=18)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    price_overridden = models.BooleanField(default=False)

    reserved_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    picked_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    packed_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    dispatched_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    invoiced_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))

    class Meta:
        db_table = 'sales_order_item'


class PickingList(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        ASSIGNED = 'assigned', 'Assigned'
        IN_PROGRESS = 'in_progress', 'In Progress'
        PARTIALLY_PICKED = 'partially_picked', 'Partially Picked'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='picking_lists')
    picking_number = models.CharField(max_length=64)
    sales_order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='picking_lists')
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    assigned_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    assigned_employee_name = models.CharField(max_length=160, blank=True, default='')
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING, db_index=True)
    notes = models.TextField(blank=True, default='')
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'sales_picking_list'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'picking_number'], name='uq_sales_pick_tenant_num'),
        ]


class PickingItem(TimeStampedModel):
    picking_list = models.ForeignKey(PickingList, on_delete=models.CASCADE, related_name='items')
    sales_order_item = models.ForeignKey(SalesOrderItem, on_delete=models.CASCADE)
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    storage_location = models.ForeignKey('warehouses.StorageLocation', on_delete=models.SET_NULL, null=True, blank=True)
    required_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    picked_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    status = models.CharField(max_length=24, default='pending')
    unavailability_reason = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'sales_picking_item'


class PackingRecord(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        IN_PROGRESS = 'in_progress', 'In Progress'
        PARTIALLY_PACKED = 'partially_packed', 'Partially Packed'
        PACKED = 'packed', 'Packed'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='packing_records')
    packing_number = models.CharField(max_length=64)
    sales_order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='packing_records')
    picking_list = models.ForeignKey(PickingList, on_delete=models.CASCADE, related_name='packing_records')
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    packing_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    packing_employee_name = models.CharField(max_length=160, blank=True, default='')
    packing_date = models.DateField(default=timezone.localdate)
    package_count = models.PositiveIntegerField(default=1)
    total_weight_kg = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PACKED, db_index=True)
    packages = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'sales_packing_record'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'packing_number'], name='uq_sales_pack_tenant_num'),
        ]


class DispatchRecord(TimeStampedModel):
    class Status(models.TextChoices):
        PREPARING = 'preparing', 'Preparing'
        READY_FOR_DISPATCH = 'ready_for_dispatch', 'Ready for Dispatch'
        DISPATCHED = 'dispatched', 'Dispatched'
        IN_TRANSIT = 'in_transit', 'In Transit'
        DELIVERED = 'delivered', 'Delivered'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='dispatches')
    dispatch_number = models.CharField(max_length=64)
    shipment_number = models.CharField(max_length=64)
    challan_number = models.CharField(max_length=64)
    sales_order = models.ForeignKey(SalesOrder, on_delete=models.CASCADE, related_name='dispatches')
    packing_record = models.ForeignKey(PackingRecord, on_delete=models.SET_NULL, null=True, blank=True)
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT)
    delivery_address = models.JSONField(default=dict)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    delivery_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    delivery_employee_name = models.CharField(max_length=160, blank=True, default='')
    transporter_name = models.CharField(max_length=160, blank=True, default='')
    vehicle_number = models.CharField(max_length=64, blank=True, default='')
    tracking_reference = models.CharField(max_length=120, blank=True, default='')
    dispatch_date = models.DateField(default=timezone.localdate)
    package_count = models.PositiveIntegerField(default=1)
    total_dispatch_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PREPARING, db_index=True)
    stock_deducted = models.BooleanField(default=False)
    stock_deducted_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    delivery_notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'sales_dispatch'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'dispatch_number'], name='uq_sales_dispatch_tenant_num'),
        ]


class DispatchItem(TimeStampedModel):
    dispatch = models.ForeignKey(DispatchRecord, on_delete=models.CASCADE, related_name='items')
    sales_order_item = models.ForeignKey(SalesOrderItem, on_delete=models.CASCADE)
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    ordered_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    packed_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    previously_dispatched_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    dispatch_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))

    class Meta:
        db_table = 'sales_dispatch_item'


class SalesInvoice(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        ISSUED = 'issued', 'Issued'
        PARTIALLY_PAID = 'partially_paid', 'Partially Paid'
        PAID = 'paid', 'Paid'
        OVERDUE = 'overdue', 'Overdue'
        CANCELLED = 'cancelled', 'Cancelled'
        CREDITED = 'credited', 'Credited'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='sales_invoices')
    invoice_number = models.CharField(max_length=64)
    sales_order = models.ForeignKey(SalesOrder, on_delete=models.PROTECT, related_name='invoices')
    dispatch = models.ForeignKey(DispatchRecord, on_delete=models.SET_NULL, null=True, blank=True, related_name='invoices')
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='invoices')
    billing_address = models.JSONField(default=dict)
    shipping_address = models.JSONField(default=dict)
    place_of_supply_state = models.CharField(max_length=100, blank=True, default='')
    supply_type = models.CharField(max_length=16, default='intra_state')
    pricing_mode = models.CharField(max_length=16, default='exclusive')
    invoice_date = models.DateField(default=timezone.localdate)
    due_date = models.DateField()

    subtotal = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    discount_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    additional_charges = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    paid_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    credited_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    outstanding_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)
    issued_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'sales_invoice'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'invoice_number'], name='uq_sales_inv_tenant_num'),
        ]


class SalesInvoiceItem(TimeStampedModel):
    invoice = models.ForeignKey(SalesInvoice, on_delete=models.CASCADE, related_name='items')
    sales_order_item = models.ForeignKey(SalesOrderItem, on_delete=models.PROTECT, null=True, blank=True)
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    hsn_code = models.CharField(max_length=32, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=18, decimal_places=2)
    discount_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    gst_rate = models.PositiveSmallIntegerField(default=18)
    cgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    class Meta:
        db_table = 'sales_invoice_item'


class PaymentRecord(TimeStampedModel):
    class Direction(models.TextChoices):
        INBOUND_CUSTOMER = 'inbound_customer', 'Inbound Customer Collection'
        OUTBOUND_SUPPLIER = 'outbound_supplier', 'Outbound Supplier Payment'

    class Method(models.TextChoices):
        CASH = 'Cash', 'Cash'
        BANK_TRANSFER = 'Bank Transfer', 'Bank Transfer'
        UPI = 'UPI', 'UPI'
        CHEQUE = 'Cheque', 'Cheque'
        CARD = 'Card', 'Card'
        OTHER = 'Other', 'Other'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='payments')
    payment_reference = models.CharField(max_length=80)
    direction = models.CharField(max_length=24, choices=Direction.choices, db_index=True)
    sales_invoice = models.ForeignKey(SalesInvoice, on_delete=models.PROTECT, null=True, blank=True, related_name='payments')
    purchase_bill = models.ForeignKey('purchasing.PurchaseBill', on_delete=models.PROTECT, null=True, blank=True, related_name='payments')
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, null=True, blank=True, related_name='payments')
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, null=True, blank=True, related_name='payments')
    document_number = models.CharField(max_length=64)
    party_name = models.CharField(max_length=200)
    payment_date = models.DateField(default=timezone.localdate)
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    payment_method = models.CharField(max_length=24, choices=Method.choices, default=Method.BANK_TRANSFER)
    payment_account_id = models.UUIDField(null=True, blank=True)
    payment_account_name = models.CharField(max_length=160, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    idempotency_key = models.CharField(max_length=128, blank=True, default='')
    recorded_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'sales_payment_record'
        ordering = ('-created_at',)
