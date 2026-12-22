from decimal import Decimal

from rest_framework import serializers

from .models import (
    CreditNote,
    DebitNote,
    PurchaseReturn,
    PurchaseReturnItem,
    ReplacementOrder,
    SalesReturn,
    SalesReturnItem,
)

INSPECTION_CONDITIONS = [
    ('good_condition', 'Good Condition'),
    ('damaged', 'Damaged'),
    ('expired', 'Expired'),
    ('unusable', 'Unusable'),
    ('needs_further_inspection', 'Needs Further Inspection'),
]

RETURN_DISPOSITIONS = [
    ('restock', 'Restock'),
    ('damaged_inventory', 'Damaged Inventory'),
    ('supplier_return', 'Supplier Return'),
    ('replacement', 'Replacement'),
    ('refund_credit', 'Refund Credit'),
    ('reject_return', 'Reject Return'),
]


class SalesReturnItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    returned_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = SalesReturnItem
        fields = (
            'id', 'sales_order_item_id', 'product_id', 'product_name', 'sku', 'variant_id',
            'variant_name', 'unit_name', 'returned_quantity', 'unit_price', 'gst_rate',
            'line_total', 'inspection_condition', 'disposition', 'inspection_notes',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class SalesReturnSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    invoice_number = serializers.SerializerMethodField()
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    credit_note_id = serializers.SerializerMethodField()
    credit_note_number = serializers.SerializerMethodField()
    replacement_order_id = serializers.SerializerMethodField()
    replacement_number = serializers.SerializerMethodField()
    total_return_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    items = SalesReturnItemSerializer(many=True, read_only=True)

    class Meta:
        model = SalesReturn
        fields = (
            'id', 'tenant_id', 'return_number', 'customer_id', 'customer_name',
            'sales_order_id', 'order_number', 'invoice_id', 'invoice_number',
            'warehouse_id', 'warehouse_name', 'return_date', 'reason', 'status',
            'items', 'total_return_value', 'stock_posted', 'stock_posted_at',
            'credit_note_id', 'credit_note_number', 'replacement_order_id',
            'replacement_number', 'notes', 'attachments', 'created_by_name',
            'approved_by_name', 'inspected_by_name', 'inspected_at',
            'created_at', 'updated_at',
        )

    def get_invoice_number(self, obj) -> str | None:
        return obj.invoice.invoice_number if obj.invoice else None

    def get_credit_note_id(self, obj) -> str | None:
        return str(obj.credit_note.id) if hasattr(obj, 'credit_note') and obj.credit_note else None

    def get_credit_note_number(self, obj) -> str | None:
        return obj.credit_note.credit_note_number if hasattr(obj, 'credit_note') and obj.credit_note else None

    def get_replacement_order_id(self, obj) -> str | None:
        return str(obj.replacement_order.id) if hasattr(obj, 'replacement_order') and obj.replacement_order else None

    def get_replacement_number(self, obj) -> str | None:
        return obj.replacement_order.replacement_number if hasattr(obj, 'replacement_order') and obj.replacement_order else None


class CreateSalesReturnItemInputSerializer(serializers.Serializer):
    sales_order_item_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    returned_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    gst_rate = serializers.IntegerField(min_value=0, max_value=28, default=18)


class CreateSalesReturnSerializer(serializers.Serializer):
    sales_order_id = serializers.UUIDField()
    invoice_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    warehouse_id = serializers.UUIDField()
    return_date = serializers.DateField()
    reason = serializers.CharField(max_length=64)
    submit_for_approval = serializers.BooleanField(default=True)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = CreateSalesReturnItemInputSerializer(many=True, min_length=1)


class InspectSalesReturnItemInputSerializer(serializers.Serializer):
    item_id = serializers.UUIDField()
    inspection_condition = serializers.ChoiceField(choices=INSPECTION_CONDITIONS)
    disposition = serializers.ChoiceField(choices=RETURN_DISPOSITIONS)
    inspection_notes = serializers.CharField(required=False, allow_blank=True, default='')


class InspectSalesReturnSerializer(serializers.Serializer):
    create_credit_note = serializers.BooleanField(default=True)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = InspectSalesReturnItemInputSerializer(many=True, min_length=1)


class PurchaseReturnItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    previously_returned_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    return_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_cost = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = PurchaseReturnItem
        fields = (
            'id', 'product_id', 'product_name', 'sku', 'variant_id', 'variant_name',
            'unit_name', 'received_quantity', 'previously_returned_quantity',
            'return_quantity', 'unit_cost', 'gst_rate', 'line_total', 'batch_number',
            'deduct_from',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class PurchaseReturnSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    po_number = serializers.CharField(source='purchase_order.po_number', read_only=True)
    grn_number = serializers.CharField(source='grn.grn_number', read_only=True)
    bill_number = serializers.SerializerMethodField()
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    debit_note_id = serializers.SerializerMethodField()
    debit_note_number = serializers.SerializerMethodField()
    total_return_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    items = PurchaseReturnItemSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseReturn
        fields = (
            'id', 'tenant_id', 'return_number', 'supplier_id', 'supplier_name',
            'purchase_order_id', 'po_number', 'grn_id', 'grn_number',
            'purchase_bill_id', 'bill_number', 'warehouse_id', 'warehouse_name',
            'return_date', 'reason', 'status', 'items', 'total_return_value',
            'stock_deducted', 'stock_deducted_at', 'debit_note_id',
            'debit_note_number', 'notes', 'created_by_name', 'approved_by_name',
            'created_at', 'updated_at',
        )

    def get_bill_number(self, obj) -> str | None:
        return obj.purchase_bill.bill_number if obj.purchase_bill else None

    def get_debit_note_id(self, obj) -> str | None:
        return str(obj.debit_note.id) if hasattr(obj, 'debit_note') and obj.debit_note else None

    def get_debit_note_number(self, obj) -> str | None:
        return obj.debit_note.debit_note_number if hasattr(obj, 'debit_note') and obj.debit_note else None


class CreatePurchaseReturnItemInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    return_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    batch_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    deduct_from = serializers.ChoiceField(choices=[('available', 'Available'), ('damaged', 'Damaged')], default='available')


class CreatePurchaseReturnSerializer(serializers.Serializer):
    purchase_order_id = serializers.UUIDField()
    grn_id = serializers.UUIDField()
    purchase_bill_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    warehouse_id = serializers.UUIDField()
    return_date = serializers.DateField()
    reason = serializers.CharField(max_length=64)
    submit_for_approval = serializers.BooleanField(default=True)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = CreatePurchaseReturnItemInputSerializer(many=True, min_length=1)


class CreditNoteSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    invoice_number = serializers.SerializerMethodField()
    return_number = serializers.SerializerMethodField()
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    applied_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    unapplied_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = CreditNote
        fields = (
            'id', 'tenant_id', 'credit_note_number', 'customer_id', 'customer_name',
            'invoice_id', 'invoice_number', 'sales_return_id', 'return_number',
            'reason', 'items', 'taxable_value', 'cgst_total', 'sgst_total',
            'igst_total', 'round_off', 'grand_total', 'applied_amount',
            'unapplied_amount', 'status', 'issue_date', 'notes', 'created_by_name',
            'created_at',
        )

    def get_invoice_number(self, obj) -> str | None:
        return obj.invoice.invoice_number if obj.invoice else None

    def get_return_number(self, obj) -> str | None:
        return obj.sales_return.return_number if obj.sales_return else None


class DebitNoteSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    bill_number = serializers.SerializerMethodField()
    return_number = serializers.SerializerMethodField()
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    applied_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    unapplied_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = DebitNote
        fields = (
            'id', 'tenant_id', 'debit_note_number', 'supplier_id', 'supplier_name',
            'purchase_bill_id', 'bill_number', 'purchase_return_id', 'return_number',
            'reason', 'items', 'taxable_value', 'cgst_total', 'sgst_total',
            'igst_total', 'round_off', 'grand_total', 'applied_amount',
            'unapplied_amount', 'status', 'issue_date', 'notes', 'created_by_name',
            'created_at',
        )

    def get_bill_number(self, obj) -> str | None:
        return obj.purchase_bill.bill_number if obj.purchase_bill else None

    def get_return_number(self, obj) -> str | None:
        return obj.purchase_return.return_number if obj.purchase_return else None


class ReplacementOrderSerializer(serializers.ModelSerializer):
    return_number = serializers.CharField(source='sales_return.return_number', read_only=True)
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    linked_sales_order_number = serializers.CharField(source='linked_sales_order.order_number', read_only=True)

    class Meta:
        model = ReplacementOrder
        fields = (
            'id', 'tenant_id', 'replacement_number', 'sales_return_id', 'return_number',
            'customer_id', 'customer_name', 'warehouse_id', 'warehouse_name',
            'linked_sales_order_id', 'linked_sales_order_number', 'items', 'status',
            'notes', 'created_by_name', 'created_at', 'updated_at',
        )
