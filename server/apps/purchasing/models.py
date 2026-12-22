from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class PurchaseRequisition(TimeStampedModel):
    class Priority(models.TextChoices):
        LOW = 'low', 'Low'
        NORMAL = 'normal', 'Normal'
        HIGH = 'high', 'High'
        URGENT = 'urgent', 'Urgent'

    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING_APPROVAL = 'pending_approval', 'Pending Approval'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'
        CONVERTED_TO_PO = 'converted_to_po', 'Converted to PO'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='purchase_requisitions')
    requisition_number = models.CharField(max_length=64)
    requested_by_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    requested_by_name = models.CharField(max_length=160)
    required_warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT, related_name='purchase_requisitions')
    requested_date = models.DateField(default=timezone.localdate)
    required_date = models.DateField()
    priority = models.CharField(max_length=16, choices=Priority.choices, default=Priority.NORMAL)
    reason = models.TextField()
    notes = models.TextField(blank=True, default='')
    attachments = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')
    approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True, default='')
    converted_purchase_order_id = models.UUIDField(null=True, blank=True)
    converted_purchase_order_number = models.CharField(max_length=64, blank=True, default='')
    activity_history = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = 'purchasing_requisition'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'requisition_number'], name='uq_purch_req_tenant_num'),
        ]


class RequisitionItem(TimeStampedModel):
    requisition = models.ForeignKey(PurchaseRequisition, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    requested_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    estimated_unit_cost = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    preferred_supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.SET_NULL, null=True, blank=True)

    class Meta:
        db_table = 'purchasing_requisition_item'


class RequisitionComment(TimeStampedModel):
    requisition = models.ForeignKey(PurchaseRequisition, on_delete=models.CASCADE, related_name='comments')
    author_name = models.CharField(max_length=160)
    author_role = models.CharField(max_length=80)
    message = models.TextField()

    class Meta:
        db_table = 'purchasing_requisition_comment'
        ordering = ('created_at',)


class SupplierQuotation(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        RECEIVED = 'received', 'Received'
        UNDER_REVIEW = 'under_review', 'Under Review'
        ACCEPTED = 'accepted', 'Accepted'
        REJECTED = 'rejected', 'Rejected'
        EXPIRED = 'expired', 'Expired'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='supplier_quotations')
    quotation_number = models.CharField(max_length=64)
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='quotations')
    supplier_gstin = models.CharField(max_length=32, blank=True, default='')
    payment_terms = models.CharField(max_length=40, default='30 days')
    quote_date = models.DateField(default=timezone.localdate)
    valid_until = models.DateField()
    delivery_lead_time_days = models.PositiveIntegerField(default=3)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.RECEIVED, db_index=True)
    requisition = models.ForeignKey(PurchaseRequisition, on_delete=models.SET_NULL, null=True, blank=True, related_name='quotations')
    notes = models.TextField(blank=True, default='')
    converted_purchase_order_id = models.UUIDField(null=True, blank=True)
    converted_purchase_order_number = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        db_table = 'purchasing_supplier_quotation'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'quotation_number'], name='uq_purch_quot_tenant_num'),
        ]


class SupplierQuotationItem(TimeStampedModel):
    quotation = models.ForeignKey(SupplierQuotation, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    supplier_product_code = models.CharField(max_length=80, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    quoted_unit_price = models.DecimalField(max_digits=18, decimal_places=2)
    gst_rate = models.PositiveSmallIntegerField(default=18)
    min_order_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('1.000'))
    lead_time_days = models.PositiveIntegerField(default=3)

    class Meta:
        db_table = 'purchasing_supplier_quotation_item'


class PurchaseOrder(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING_APPROVAL = 'pending_approval', 'Pending Approval'
        APPROVED = 'approved', 'Approved'
        SENT_TO_SUPPLIER = 'sent_to_supplier', 'Sent to Supplier'
        CONFIRMED = 'confirmed', 'Confirmed'
        PARTIALLY_RECEIVED = 'partially_received', 'Partially Received'
        FULLY_RECEIVED = 'fully_received', 'Fully Received'
        CLOSED = 'closed', 'Closed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='purchase_orders')
    po_number = models.CharField(max_length=64)
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='purchase_orders')
    destination_warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT, related_name='purchase_orders')
    payment_terms = models.CharField(max_length=40, default='30 days')
    order_date = models.DateField(default=timezone.localdate)
    expected_delivery_date = models.DateField()
    shipping_method = models.CharField(max_length=100, blank=True, default='')
    delivery_instructions = models.TextField(blank=True, default='')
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
    total_ordered_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    total_received_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    requisition = models.ForeignKey(PurchaseRequisition, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_orders')
    quotation = models.ForeignKey(SupplierQuotation, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_orders')
    reference_number = models.CharField(max_length=80, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    terms_and_conditions = models.TextField(blank=True, default='')
    attachments = models.JSONField(default=list, blank=True)
    created_by_name = models.CharField(max_length=160)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')
    approved_at = models.DateTimeField(null=True, blank=True)
    supplier_confirmed_at = models.DateTimeField(null=True, blank=True)
    activity_history = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = 'purchasing_order'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'po_number'], name='uq_purch_po_tenant_num'),
        ]


class PurchaseOrderItem(TimeStampedModel):
    purchase_order = models.ForeignKey(PurchaseOrder, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    hsn_code = models.CharField(max_length=32, blank=True, default='')
    supplier_product_code = models.CharField(max_length=80, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    ordered_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    received_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    rejected_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    purchase_price = models.DecimalField(max_digits=18, decimal_places=2)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    gst_rate = models.PositiveSmallIntegerField(default=18)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    class Meta:
        db_table = 'purchasing_order_item'


class GoodsReceiptNote(TimeStampedModel):
    class Status(models.TextChoices):
        POSTED = 'posted', 'Posted'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='grns')
    grn_number = models.CharField(max_length=64)
    purchase_order = models.ForeignKey(PurchaseOrder, on_delete=models.PROTECT, related_name='grns')
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='grns')
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT, related_name='grns')
    received_date = models.DateField(default=timezone.localdate)
    received_by_name = models.CharField(max_length=160)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.POSTED)
    stock_posted = models.BooleanField(default=True)
    stock_posted_at = models.DateTimeField(default=timezone.now)
    total_accepted_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    total_rejected_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'purchasing_grn'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'grn_number'], name='uq_purch_grn_tenant_num'),
        ]


class GrnItem(TimeStampedModel):
    grn = models.ForeignKey(GoodsReceiptNote, on_delete=models.CASCADE, related_name='items')
    po_item = models.ForeignKey(PurchaseOrderItem, on_delete=models.PROTECT, related_name='grn_items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    ordered_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    previously_received_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    received_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    accepted_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    rejected_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    storage_location = models.ForeignKey('warehouses.StorageLocation', on_delete=models.SET_NULL, null=True, blank=True)
    batch_number = models.CharField(max_length=80, blank=True, default='')
    expiry_date = models.DateField(null=True, blank=True)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=2)
    rejection_reason = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'purchasing_grn_item'


class PurchaseBill(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        RECORDED = 'recorded', 'Recorded'
        PARTIALLY_PAID = 'partially_paid', 'Partially Paid'
        PAID = 'paid', 'Paid'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='purchase_bills')
    bill_number = models.CharField(max_length=64)
    supplier_invoice_number = models.CharField(max_length=80)
    supplier_invoice_date = models.DateField()
    due_date = models.DateField()
    purchase_order = models.ForeignKey(PurchaseOrder, on_delete=models.PROTECT, related_name='bills')
    grns = models.ManyToManyField(GoodsReceiptNote, related_name='bills')
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='bills')
    supply_type = models.CharField(max_length=16, default='intra_state')

    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    additional_charges = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    paid_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    debited_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    outstanding_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    status = models.CharField(max_length=24, choices=Status.choices, default=Status.RECORDED, db_index=True)
    notes = models.TextField(blank=True, default='')
    attachments = models.JSONField(default=list, blank=True)
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'purchasing_bill'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'bill_number'], name='uq_purch_bill_tenant_num'),
        ]


class PurchaseBillItem(TimeStampedModel):
    bill = models.ForeignKey(PurchaseBill, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    hsn_code = models.CharField(max_length=32, blank=True, default='')
    unit_name = models.CharField(max_length=64)
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=2)
    gst_rate = models.PositiveSmallIntegerField(default=18)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))

    class Meta:
        db_table = 'purchasing_bill_item'
