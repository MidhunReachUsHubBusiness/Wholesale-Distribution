from decimal import Decimal

from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class SalesReturn(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        SUBMITTED = 'submitted', 'Submitted'
        PENDING_APPROVAL = 'pending_approval', 'Pending Approval'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'
        UNDER_INSPECTION = 'under_inspection', 'Under Inspection'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='sales_returns')
    return_number = models.CharField(max_length=64)
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='sales_returns')
    sales_order = models.ForeignKey('sales.SalesOrder', on_delete=models.PROTECT, related_name='sales_returns')
    invoice = models.ForeignKey('sales.SalesInvoice', on_delete=models.SET_NULL, null=True, blank=True, related_name='sales_returns')
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    return_date = models.DateField(default=timezone.localdate)
    reason = models.CharField(max_length=64)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    total_return_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    stock_posted = models.BooleanField(default=False)
    stock_posted_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    attachments = models.JSONField(default=list, blank=True)
    created_by_name = models.CharField(max_length=160)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')
    inspected_by_name = models.CharField(max_length=160, blank=True, default='')
    inspected_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'returns_sales_return'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'return_number'], name='uq_ret_sr_tenant_num'),
        ]


class SalesReturnItem(TimeStampedModel):
    sales_return = models.ForeignKey(SalesReturn, on_delete=models.CASCADE, related_name='items')
    sales_order_item = models.ForeignKey('sales.SalesOrderItem', on_delete=models.SET_NULL, null=True, blank=True)
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    returned_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_price = models.DecimalField(max_digits=18, decimal_places=2)
    gst_rate = models.PositiveSmallIntegerField(default=18)
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    inspection_condition = models.CharField(max_length=40, blank=True, default='')
    disposition = models.CharField(max_length=40, blank=True, default='')
    inspection_notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'returns_sales_return_item'


class CreditNote(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        ISSUED = 'issued', 'Issued'
        APPLIED = 'applied', 'Applied'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='credit_notes')
    credit_note_number = models.CharField(max_length=64)
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='credit_notes')
    invoice = models.ForeignKey('sales.SalesInvoice', on_delete=models.SET_NULL, null=True, blank=True, related_name='credit_notes')
    sales_return = models.OneToOneField(SalesReturn, on_delete=models.SET_NULL, null=True, blank=True, related_name='credit_note')
    reason = models.TextField()
    items = models.JSONField(default=list, blank=True)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    applied_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    unapplied_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ISSUED)
    issue_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'returns_credit_note'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'credit_note_number'], name='uq_ret_cn_tenant_num'),
        ]


class PurchaseReturn(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING_APPROVAL = 'pending_approval', 'Pending Approval'
        APPROVED = 'approved', 'Approved'
        PREPARED = 'prepared', 'Prepared'
        DISPATCHED_TO_SUPPLIER = 'dispatched_to_supplier', 'Dispatched to Supplier'
        SUPPLIER_CONFIRMED = 'supplier_confirmed', 'Supplier Confirmed'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='purchase_returns')
    return_number = models.CharField(max_length=64)
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='purchase_returns')
    purchase_order = models.ForeignKey('purchasing.PurchaseOrder', on_delete=models.PROTECT, related_name='purchase_returns')
    grn = models.ForeignKey('purchasing.GoodsReceiptNote', on_delete=models.PROTECT, related_name='purchase_returns')
    purchase_bill = models.ForeignKey('purchasing.PurchaseBill', on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_returns')
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    return_date = models.DateField(default=timezone.localdate)
    reason = models.CharField(max_length=64)
    status = models.CharField(max_length=28, choices=Status.choices, default=Status.DRAFT, db_index=True)
    total_return_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    stock_deducted = models.BooleanField(default=False)
    stock_deducted_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')

    class Meta:
        db_table = 'returns_purchase_return'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'return_number'], name='uq_ret_pr_tenant_num'),
        ]


class PurchaseReturnItem(TimeStampedModel):
    purchase_return = models.ForeignKey(PurchaseReturn, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('catalog.Product', on_delete=models.PROTECT)
    variant = models.ForeignKey('catalog.ProductVariant', on_delete=models.SET_NULL, null=True, blank=True)
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    received_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    previously_returned_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    return_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=2)
    gst_rate = models.PositiveSmallIntegerField(default=18)
    line_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    batch_number = models.CharField(max_length=80, blank=True, default='')
    deduct_from = models.CharField(max_length=16, default='available')

    class Meta:
        db_table = 'returns_purchase_return_item'


class DebitNote(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        ISSUED = 'issued', 'Issued'
        APPLIED = 'applied', 'Applied'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='debit_notes')
    debit_note_number = models.CharField(max_length=64)
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.PROTECT, related_name='debit_notes')
    purchase_bill = models.ForeignKey('purchasing.PurchaseBill', on_delete=models.SET_NULL, null=True, blank=True, related_name='debit_notes')
    purchase_return = models.OneToOneField(PurchaseReturn, on_delete=models.SET_NULL, null=True, blank=True, related_name='debit_note')
    reason = models.TextField()
    items = models.JSONField(default=list, blank=True)
    taxable_value = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    cgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    sgst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    igst_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    round_off = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    applied_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    unapplied_amount = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ISSUED)
    issue_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'returns_debit_note'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'debit_note_number'], name='uq_ret_dn_tenant_num'),
        ]


class ReplacementOrder(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        RESERVED = 'reserved', 'Reserved'
        IN_FULFILMENT = 'in_fulfilment', 'In Fulfilment'
        DISPATCHED = 'dispatched', 'Dispatched'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='replacement_orders')
    replacement_number = models.CharField(max_length=64)
    sales_return = models.OneToOneField(SalesReturn, on_delete=models.CASCADE, related_name='replacement_order')
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    linked_sales_order = models.ForeignKey('sales.SalesOrder', on_delete=models.PROTECT, related_name='replacement_links')
    items = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING)
    notes = models.TextField(blank=True, default='')
    created_by_name = models.CharField(max_length=160)

    class Meta:
        db_table = 'returns_replacement_order'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'replacement_number'], name='uq_ret_rep_tenant_num'),
        ]
