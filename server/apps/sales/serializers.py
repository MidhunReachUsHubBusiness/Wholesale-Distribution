from decimal import Decimal

from rest_framework import serializers

from apps.purchasing.serializers import _warehouse_address_dict

from .models import (
    DispatchItem,
    DispatchRecord,
    PackingRecord,
    PaymentRecord,
    PickingItem,
    PickingList,
    SalesInvoice,
    SalesInvoiceItem,
    SalesOrder,
    SalesOrderItem,
    SalesQuotation,
    SalesQuotationItem,
)


class SalesQuotationItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=False)
    discount_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = SalesQuotationItem
        fields = (
            'id', 'product_id', 'product_name', 'sku', 'hsn_code', 'variant_id', 'variant_name',
            'unit_name', 'quantity', 'unit_price', 'min_selling_price', 'discount_percent',
            'discount_amount', 'gst_rate', 'taxable_value', 'cgst_amount', 'sgst_amount',
            'igst_amount', 'line_total', 'price_overridden',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class SalesQuotationSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    customer_gstin = serializers.CharField(source='customer.gstin', read_only=True)
    customer_group_name = serializers.SerializerMethodField()
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    subtotal = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    item_discounts = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    order_discount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    items = SalesQuotationItemSerializer(many=True, read_only=True)

    class Meta:
        model = SalesQuotation
        fields = (
            'id', 'tenant_id', 'quotation_number', 'customer_id', 'customer_name',
            'customer_gstin', 'customer_group_name', 'pricing_level', 'quotation_date',
            'expiry_date', 'billing_address', 'shipping_address', 'warehouse_id',
            'warehouse_name', 'supply_type', 'pricing_mode', 'items', 'subtotal',
            'item_discounts', 'order_discount', 'additional_charges', 'taxable_value',
            'cgst_total', 'sgst_total', 'igst_total', 'round_off', 'grand_total',
            'status', 'converted_order_id', 'converted_order_number', 'notes',
            'terms_and_conditions', 'created_by_name', 'created_at', 'updated_at',
        )

    def get_customer_group_name(self, obj) -> str | None:
        return obj.customer.group.name if obj.customer.group else None


class SalesLineInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal('0.00'), max_value=Decimal('100.00'), default=Decimal('0.00'))
    gst_rate = serializers.IntegerField(min_value=0, max_value=28, default=18)
    hsn_code = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')


class CreateSalesQuotationSerializer(serializers.Serializer):
    customer_id = serializers.UUIDField()
    warehouse_id = serializers.UUIDField()
    quotation_date = serializers.DateField()
    expiry_date = serializers.DateField()
    billing_address = serializers.DictField(required=False)
    shipping_address = serializers.DictField(required=False)
    pricing_mode = serializers.ChoiceField(choices=[('exclusive', 'Exclusive'), ('inclusive', 'Inclusive')], default='exclusive')
    order_discount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    terms_and_conditions = serializers.CharField(required=False, allow_blank=True, default='')
    items = SalesLineInputSerializer(many=True, min_length=1)


class SalesOrderItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=False)
    discount_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    reserved_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    picked_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    packed_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    dispatched_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    invoiced_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = SalesOrderItem
        fields = (
            'id', 'product_id', 'product_name', 'sku', 'hsn_code', 'variant_id', 'variant_name',
            'unit_name', 'quantity', 'unit_price', 'min_selling_price', 'discount_percent',
            'discount_amount', 'gst_rate', 'taxable_value', 'cgst_amount', 'sgst_amount',
            'igst_amount', 'line_total', 'price_overridden', 'reserved_quantity',
            'picked_quantity', 'packed_quantity', 'dispatched_quantity', 'invoiced_quantity',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class SalesOrderSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    customer_contact = serializers.CharField(source='customer.contact_person', read_only=True)
    customer_email = serializers.CharField(source='customer.email', read_only=True)
    customer_phone = serializers.CharField(source='customer.phone', read_only=True)
    customer_gstin = serializers.CharField(source='customer.gstin', read_only=True)
    customer_group_name = serializers.SerializerMethodField()
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    quotation_number = serializers.SerializerMethodField()

    customer_credit_limit = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    customer_outstanding_at_order = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    subtotal = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    item_discounts = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    order_discount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    total_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    reserved_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    picked_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    packed_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    dispatched_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    invoiced_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    items = SalesOrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = SalesOrder
        fields = (
            'id', 'tenant_id', 'order_number', 'customer_id', 'customer_name',
            'customer_contact', 'customer_email', 'customer_phone', 'customer_gstin',
            'customer_group_name', 'pricing_level', 'customer_credit_limit',
            'customer_outstanding_at_order', 'billing_address', 'shipping_address',
            'warehouse_id', 'warehouse_name', 'order_date', 'expected_delivery_date',
            'sales_executive_id', 'sales_executive_name', 'customer_reference',
            'payment_terms', 'supply_type', 'pricing_mode', 'items', 'subtotal',
            'item_discounts', 'order_discount', 'additional_charges', 'taxable_value',
            'cgst_total', 'sgst_total', 'igst_total', 'round_off', 'grand_total',
            'total_quantity', 'reserved_quantity', 'picked_quantity', 'packed_quantity',
            'dispatched_quantity', 'invoiced_quantity', 'status', 'payment_status',
            'fulfilment_status', 'credit_limit_warning', 'credit_override_approved',
            'credit_override_by_name', 'stock_reserved', 'shortage_count', 'quotation_id',
            'quotation_number', 'is_replacement_order', 'source_return_id', 'notes',
            'timeline', 'created_by_name', 'created_at', 'updated_at',
        )

    def get_customer_group_name(self, obj) -> str | None:
        return obj.customer.group.name if obj.customer.group else None

    def get_quotation_number(self, obj) -> str | None:
        return obj.quotation.quotation_number if obj.quotation else None


class CreateSalesOrderSerializer(serializers.Serializer):
    customer_id = serializers.UUIDField()
    warehouse_id = serializers.UUIDField()
    order_date = serializers.DateField()
    expected_delivery_date = serializers.DateField(required=False, allow_null=True, default=None)
    sales_executive_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    customer_reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    payment_terms = serializers.CharField(max_length=40, default='30 days')
    billing_address = serializers.DictField(required=False)
    shipping_address = serializers.DictField(required=False)
    pricing_mode = serializers.ChoiceField(choices=[('exclusive', 'Exclusive'), ('inclusive', 'Inclusive')], default='exclusive')
    order_discount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    quotation_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    confirm_immediately = serializers.BooleanField(default=False)
    approve_credit_override = serializers.BooleanField(default=False)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = SalesLineInputSerializer(many=True, min_length=1)


class PickingItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    storage_location_path = serializers.SerializerMethodField()
    required_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    picked_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    remaining_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = PickingItem
        fields = (
            'id', 'sales_order_item_id', 'product_id', 'product_name', 'sku', 'variant_id',
            'variant_name', 'unit_name', 'storage_location_id', 'storage_location_path',
            'required_quantity', 'picked_quantity', 'remaining_quantity', 'status',
            'unavailability_reason',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None

    def get_storage_location_path(self, obj) -> str | None:
        return obj.storage_location.full_path if obj.storage_location else None


class PickingListSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    customer_name = serializers.CharField(source='sales_order.customer.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    items = PickingItemSerializer(many=True, read_only=True)

    class Meta:
        model = PickingList
        fields = (
            'id', 'tenant_id', 'picking_number', 'sales_order_id', 'order_number',
            'customer_name', 'warehouse_id', 'warehouse_name', 'assigned_employee_id',
            'assigned_employee_name', 'status', 'notes', 'items', 'created_at',
            'updated_at', 'completed_at',
        )


class PackingRecordSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    picking_number = serializers.CharField(source='picking_list.picking_number', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    customer_name = serializers.CharField(source='sales_order.customer.name', read_only=True)
    total_weight_kg = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = PackingRecord
        fields = (
            'id', 'tenant_id', 'packing_number', 'sales_order_id', 'order_number',
            'picking_list_id', 'picking_number', 'warehouse_id', 'warehouse_name',
            'customer_name', 'packing_employee_id', 'packing_employee_name', 'packing_date',
            'package_count', 'total_weight_kg', 'status', 'packages', 'notes',
            'created_at', 'updated_at',
        )


class DispatchItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    ordered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    packed_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    previously_dispatched_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    dispatch_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    remaining_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = DispatchItem
        fields = (
            'sales_order_item_id', 'product_id', 'product_name', 'sku', 'variant_id',
            'variant_name', 'unit_name', 'ordered_quantity', 'packed_quantity',
            'previously_dispatched_quantity', 'dispatch_quantity', 'remaining_quantity',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class DispatchRecordSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    packing_number = serializers.SerializerMethodField()
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    invoice_id = serializers.SerializerMethodField()
    invoice_number = serializers.SerializerMethodField()
    invoice_status = serializers.SerializerMethodField()
    total_dispatch_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    items = DispatchItemSerializer(many=True, read_only=True)

    class Meta:
        model = DispatchRecord
        fields = (
            'id', 'tenant_id', 'dispatch_number', 'shipment_number', 'challan_number',
            'sales_order_id', 'order_number', 'packing_record_id', 'packing_number',
            'customer_id', 'customer_name', 'delivery_address', 'warehouse_id',
            'warehouse_name', 'delivery_employee_id', 'delivery_employee_name',
            'transporter_name', 'vehicle_number', 'tracking_reference', 'dispatch_date',
            'invoice_id', 'invoice_number', 'invoice_status', 'package_count',
            'total_dispatch_quantity', 'status', 'stock_deducted', 'stock_deducted_at',
            'delivered_at', 'delivery_notes', 'items', 'created_at', 'updated_at',
        )

    def get_packing_number(self, obj) -> str | None:
        return obj.packing_record.packing_number if obj.packing_record else None

    def get_invoice_id(self, obj) -> str | None:
        inv = obj.invoices.exclude(status=SalesInvoice.Status.CANCELLED).first()
        return str(inv.id) if inv else None

    def get_invoice_number(self, obj) -> str | None:
        inv = obj.invoices.exclude(status=SalesInvoice.Status.CANCELLED).first()
        return inv.invoice_number if inv else None

    def get_invoice_status(self, obj) -> str | None:
        inv = obj.invoices.exclude(status=SalesInvoice.Status.CANCELLED).first()
        return inv.status if inv else None


class SalesInvoiceItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    discount_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = SalesInvoiceItem
        fields = (
            'id', 'sales_order_item_id', 'product_id', 'product_name', 'sku', 'hsn_code',
            'variant_id', 'variant_name', 'unit_name', 'quantity', 'unit_price',
            'discount_amount', 'taxable_value', 'gst_rate', 'cgst_amount', 'sgst_amount',
            'igst_amount', 'line_total',
        )

    def get_variant_name(self, obj) -> str | None:
        return obj.variant.name if obj.variant else None


class SalesInvoiceSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    shipment_number = serializers.SerializerMethodField()
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    customer_gstin = serializers.CharField(source='customer.gstin', read_only=True)
    subtotal = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    discount_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    paid_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    credited_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    outstanding_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    items = SalesInvoiceItemSerializer(many=True, read_only=True)

    class Meta:
        model = SalesInvoice
        fields = (
            'id', 'tenant_id', 'invoice_number', 'sales_order_id', 'order_number',
            'dispatch_id', 'shipment_number', 'customer_id', 'customer_name',
            'customer_gstin', 'billing_address', 'shipping_address', 'place_of_supply_state',
            'supply_type', 'pricing_mode', 'invoice_date', 'due_date', 'items', 'subtotal',
            'discount_total', 'additional_charges', 'taxable_value', 'cgst_total',
            'sgst_total', 'igst_total', 'round_off', 'grand_total', 'paid_amount',
            'credited_amount', 'outstanding_amount', 'status', 'notes', 'created_by_name',
            'issued_at', 'created_at', 'updated_at',
        )

    def get_shipment_number(self, obj) -> str | None:
        return obj.dispatch.shipment_number if obj.dispatch else None


class CreateSalesInvoiceItemInputSerializer(serializers.Serializer):
    sales_order_item_id = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))


class CreateSalesInvoiceSerializer(serializers.Serializer):
    sales_order_id = serializers.UUIDField()
    dispatch_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    invoice_date = serializers.DateField()
    due_date = serializers.DateField()
    issue_immediately = serializers.BooleanField(default=True)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = CreateSalesInvoiceItemInputSerializer(many=True, min_length=1)


class RecordPaymentInputSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.01'))
    payment_date = serializers.DateField()
    payment_method = serializers.ChoiceField(choices=PaymentRecord.Method.choices)
    payment_account_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    payment_reference = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')


class PaymentRecordSerializer(serializers.ModelSerializer):
    document_id = serializers.SerializerMethodField()
    party_id = serializers.SerializerMethodField()
    amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = PaymentRecord
        fields = (
            'id', 'tenant_id', 'payment_reference', 'direction', 'document_id',
            'document_number', 'party_id', 'party_name', 'payment_date', 'amount',
            'payment_method', 'payment_account_id', 'payment_account_name', 'notes',
            'idempotency_key', 'recorded_by_name', 'created_at',
        )

    def get_document_id(self, obj: PaymentRecord) -> str:
        return str(obj.sales_invoice_id or obj.purchase_bill_id)

    def get_party_id(self, obj: PaymentRecord) -> str:
        return str(obj.customer_id or obj.supplier_id)
