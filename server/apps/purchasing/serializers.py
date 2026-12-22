from decimal import Decimal

from rest_framework import serializers

from apps.tenancy.models import Tenant

from .models import (
    GoodsReceiptNote,
    GrnItem,
    PurchaseBill,
    PurchaseBillItem,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseRequisition,
    RequisitionComment,
    RequisitionItem,
    SupplierQuotation,
    SupplierQuotationItem,
)


def _tenant_address_dict(tenant: Tenant) -> dict:
    data = {
        'addressLine1': tenant.address_line1,
        'city': tenant.city,
        'state': tenant.state,
        'postalCode': tenant.postal_code,
        'country': tenant.country,
    }
    if tenant.address_line2:
        data['addressLine2'] = tenant.address_line2
    return data


def _warehouse_address_dict(wh) -> dict:
    data = {
        'addressLine1': wh.address_line1,
        'city': wh.city,
        'state': wh.state,
        'postalCode': wh.postal_code,
        'country': wh.country,
    }
    if wh.address_line2:
        data['addressLine2'] = wh.address_line2
    return data


def _supplier_address_dict(sup) -> dict:
    data = {
        'addressLine1': sup.address_line1,
        'city': sup.city,
        'state': sup.state,
        'postalCode': sup.postal_code,
        'country': sup.country,
    }
    if sup.address_line2:
        data['addressLine2'] = sup.address_line2
    return data


class RequisitionItemSerializer(serializers.ModelSerializer):
    preferred_supplier_name = serializers.SerializerMethodField()
    requested_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    estimated_unit_cost = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = RequisitionItem
        fields = (
            'id',
            'product_id',
            'product_name',
            'sku',
            'unit_name',
            'requested_quantity',
            'estimated_unit_cost',
            'preferred_supplier_id',
            'preferred_supplier_name',
        )

    def get_preferred_supplier_name(self, obj: RequisitionItem) -> str | None:
        return obj.preferred_supplier.name if obj.preferred_supplier else None


class RequisitionCommentSerializer(serializers.ModelSerializer):
    class Meta:
        model = RequisitionComment
        fields = ('id', 'author_name', 'author_role', 'message', 'created_at')


class PurchaseRequisitionSerializer(serializers.ModelSerializer):
    required_warehouse_name = serializers.CharField(source='required_warehouse.name', read_only=True)
    items = RequisitionItemSerializer(many=True, read_only=True)
    comments = RequisitionCommentSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseRequisition
        fields = (
            'id',
            'tenant_id',
            'requisition_number',
            'requested_by_user_id',
            'requested_by_name',
            'required_warehouse_id',
            'required_warehouse_name',
            'requested_date',
            'required_date',
            'priority',
            'reason',
            'notes',
            'attachments',
            'items',
            'comments',
            'status',
            'approved_by_name',
            'approved_at',
            'rejection_reason',
            'converted_purchase_order_id',
            'converted_purchase_order_number',
            'activity_history',
            'created_at',
            'updated_at',
        )


class CreateRequisitionItemInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    requested_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    preferred_supplier_id = serializers.UUIDField(required=False, allow_null=True, default=None)


class CreatePurchaseRequisitionSerializer(serializers.Serializer):
    required_warehouse_id = serializers.UUIDField()
    required_date = serializers.DateField()
    priority = serializers.ChoiceField(choices=PurchaseRequisition.Priority.choices, default=PurchaseRequisition.Priority.NORMAL)
    reason = serializers.CharField()
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    submit_for_approval = serializers.BooleanField(default=True)
    items = CreateRequisitionItemInputSerializer(many=True, min_length=1)


class SupplierQuotationItemSerializer(serializers.ModelSerializer):
    quoted_unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_order_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = SupplierQuotationItem
        fields = (
            'id',
            'product_id',
            'product_name',
            'sku',
            'supplier_product_code',
            'unit_name',
            'quoted_unit_price',
            'gst_rate',
            'min_order_quantity',
            'lead_time_days',
        )


class SupplierQuotationSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    requisition_number = serializers.SerializerMethodField()
    items = SupplierQuotationItemSerializer(many=True, read_only=True)

    class Meta:
        model = SupplierQuotation
        fields = (
            'id',
            'tenant_id',
            'quotation_number',
            'supplier_id',
            'supplier_name',
            'supplier_gstin',
            'payment_terms',
            'quote_date',
            'valid_until',
            'delivery_lead_time_days',
            'status',
            'requisition_id',
            'requisition_number',
            'notes',
            'items',
            'converted_purchase_order_id',
            'converted_purchase_order_number',
            'created_at',
            'updated_at',
        )

    def get_requisition_number(self, obj: SupplierQuotation) -> str | None:
        return obj.requisition.requisition_number if obj.requisition else None


class CreateSupplierQuotationItemInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    supplier_product_code = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    quoted_unit_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    gst_rate = serializers.IntegerField(min_value=0, max_value=28, default=18)
    min_order_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'), default=Decimal('1.000'))
    lead_time_days = serializers.IntegerField(min_value=0, max_value=365, default=3)


class CreateSupplierQuotationSerializer(serializers.Serializer):
    supplier_id = serializers.UUIDField()
    quote_date = serializers.DateField()
    valid_until = serializers.DateField()
    delivery_lead_time_days = serializers.IntegerField(min_value=0, max_value=365, default=3)
    payment_terms = serializers.CharField(max_length=40, default='30 days')
    requisition_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(choices=SupplierQuotation.Status.choices, default=SupplierQuotation.Status.RECEIVED)
    items = CreateSupplierQuotationItemInputSerializer(many=True, min_length=1)


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    ordered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    rejected_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = PurchaseOrderItem
        fields = (
            'id',
            'product_id',
            'product_name',
            'sku',
            'hsn_code',
            'variant_id',
            'variant_name',
            'supplier_product_code',
            'unit_name',
            'ordered_quantity',
            'received_quantity',
            'rejected_quantity',
            'purchase_price',
            'discount_percent',
            'gst_rate',
            'taxable_value',
            'cgst_amount',
            'sgst_amount',
            'igst_amount',
            'line_total',
        )

    def get_variant_name(self, obj: PurchaseOrderItem) -> str | None:
        return obj.variant.name if obj.variant else None


class PurchaseOrderSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    supplier_contact = serializers.CharField(source='supplier.contact_person', read_only=True)
    supplier_email = serializers.CharField(source='supplier.email', read_only=True)
    supplier_phone = serializers.CharField(source='supplier.phone', read_only=True)
    supplier_address = serializers.SerializerMethodField()
    supplier_gstin = serializers.CharField(source='supplier.gstin', read_only=True)
    destination_warehouse_name = serializers.CharField(source='destination_warehouse.name', read_only=True)
    delivery_address = serializers.SerializerMethodField()
    requisition_number = serializers.SerializerMethodField()
    quotation_number = serializers.SerializerMethodField()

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
    total_ordered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    total_received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    items = PurchaseOrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseOrder
        fields = (
            'id',
            'tenant_id',
            'po_number',
            'supplier_id',
            'supplier_name',
            'supplier_contact',
            'supplier_email',
            'supplier_phone',
            'supplier_address',
            'supplier_gstin',
            'payment_terms',
            'destination_warehouse_id',
            'destination_warehouse_name',
            'delivery_address',
            'order_date',
            'expected_delivery_date',
            'shipping_method',
            'delivery_instructions',
            'supply_type',
            'pricing_mode',
            'items',
            'subtotal',
            'item_discounts',
            'order_discount',
            'additional_charges',
            'taxable_value',
            'cgst_total',
            'sgst_total',
            'igst_total',
            'round_off',
            'grand_total',
            'total_ordered_quantity',
            'total_received_quantity',
            'status',
            'requisition_id',
            'requisition_number',
            'quotation_id',
            'quotation_number',
            'reference_number',
            'notes',
            'terms_and_conditions',
            'attachments',
            'created_by_name',
            'approved_by_name',
            'approved_at',
            'supplier_confirmed_at',
            'activity_history',
            'created_at',
            'updated_at',
        )

    def get_supplier_address(self, obj: PurchaseOrder) -> dict:
        return _supplier_address_dict(obj.supplier)

    def get_delivery_address(self, obj: PurchaseOrder) -> dict:
        return _warehouse_address_dict(obj.destination_warehouse)

    def get_requisition_number(self, obj: PurchaseOrder) -> str | None:
        return obj.requisition.requisition_number if obj.requisition else None

    def get_quotation_number(self, obj: PurchaseOrder) -> str | None:
        return obj.quotation.quotation_number if obj.quotation else None


class CreatePurchaseOrderItemInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    supplier_product_code = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    ordered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'))
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal('0.00'), max_value=Decimal('100.00'), default=Decimal('0.00'))
    gst_rate = serializers.IntegerField(min_value=0, max_value=28, default=18)
    hsn_code = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')


class CreatePurchaseOrderSerializer(serializers.Serializer):
    supplier_id = serializers.UUIDField()
    destination_warehouse_id = serializers.UUIDField()
    expected_delivery_date = serializers.DateField()
    payment_terms = serializers.CharField(max_length=40, default='30 days')
    shipping_method = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    delivery_instructions = serializers.CharField(required=False, allow_blank=True, default='')
    pricing_mode = serializers.ChoiceField(choices=[('exclusive', 'Exclusive'), ('inclusive', 'Inclusive')], default='exclusive')
    order_discount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    requisition_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    quotation_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    reference_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    terms_and_conditions = serializers.CharField(required=False, allow_blank=True, default='')
    submit_for_approval = serializers.BooleanField(default=True)
    items = CreatePurchaseOrderItemInputSerializer(many=True, min_length=1)


class GrnItemSerializer(serializers.ModelSerializer):
    variant_name = serializers.SerializerMethodField()
    storage_location_path = serializers.SerializerMethodField()
    ordered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    previously_received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    accepted_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    rejected_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_cost = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = GrnItem
        fields = (
            'id',
            'po_item_id',
            'product_id',
            'product_name',
            'sku',
            'variant_id',
            'variant_name',
            'unit_name',
            'ordered_quantity',
            'previously_received_quantity',
            'received_quantity',
            'accepted_quantity',
            'rejected_quantity',
            'storage_location_id',
            'storage_location_path',
            'batch_number',
            'expiry_date',
            'unit_cost',
            'rejection_reason',
        )

    def get_variant_name(self, obj: GrnItem) -> str | None:
        return obj.variant.name if obj.variant else None

    def get_storage_location_path(self, obj: GrnItem) -> str | None:
        return obj.storage_location.full_path if obj.storage_location else None


class GoodsReceiptNoteSerializer(serializers.ModelSerializer):
    po_number = serializers.CharField(source='purchase_order.po_number', read_only=True)
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    total_accepted_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    total_rejected_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    items = GrnItemSerializer(many=True, read_only=True)

    class Meta:
        model = GoodsReceiptNote
        fields = (
            'id',
            'tenant_id',
            'grn_number',
            'purchase_order_id',
            'po_number',
            'supplier_id',
            'supplier_name',
            'warehouse_id',
            'warehouse_name',
            'received_date',
            'received_by_name',
            'status',
            'stock_posted',
            'stock_posted_at',
            'total_accepted_quantity',
            'total_rejected_quantity',
            'items',
            'notes',
            'created_at',
        )


class CreateGrnItemInputSerializer(serializers.Serializer):
    po_item_id = serializers.UUIDField()
    received_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))
    accepted_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))
    rejected_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))
    storage_location_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    batch_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    expiry_date = serializers.DateField(required=False, allow_null=True, default=None)
    rejection_reason = serializers.CharField(required=False, allow_blank=True, default='')


class CreateGrnSerializer(serializers.Serializer):
    purchase_order_id = serializers.UUIDField()
    received_date = serializers.DateField()
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    items = CreateGrnItemInputSerializer(many=True, min_length=1)


class PurchaseBillItemSerializer(serializers.ModelSerializer):
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    unit_cost = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    line_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = PurchaseBillItem
        fields = (
            'id',
            'product_id',
            'product_name',
            'sku',
            'hsn_code',
            'unit_name',
            'quantity',
            'unit_cost',
            'gst_rate',
            'taxable_value',
            'cgst_amount',
            'sgst_amount',
            'igst_amount',
            'line_total',
        )


class PurchaseBillSerializer(serializers.ModelSerializer):
    po_number = serializers.CharField(source='purchase_order.po_number', read_only=True)
    grn_ids = serializers.SerializerMethodField()
    grn_numbers = serializers.SerializerMethodField()
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    supplier_gstin = serializers.CharField(source='supplier.gstin', read_only=True)
    taxable_value = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    cgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    sgst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    igst_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    round_off = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    grand_total = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    paid_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    debited_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    outstanding_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    items = PurchaseBillItemSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseBill
        fields = (
            'id',
            'tenant_id',
            'bill_number',
            'supplier_invoice_number',
            'supplier_invoice_date',
            'due_date',
            'purchase_order_id',
            'po_number',
            'grn_ids',
            'grn_numbers',
            'supplier_id',
            'supplier_name',
            'supplier_gstin',
            'supply_type',
            'items',
            'taxable_value',
            'additional_charges',
            'cgst_total',
            'sgst_total',
            'igst_total',
            'round_off',
            'grand_total',
            'paid_amount',
            'debited_amount',
            'outstanding_amount',
            'status',
            'notes',
            'attachments',
            'created_by_name',
            'created_at',
            'updated_at',
        )

    def get_grn_ids(self, obj: PurchaseBill) -> list[str]:
        return [str(g.id) for g in obj.grns.all()]

    def get_grn_numbers(self, obj: PurchaseBill) -> list[str]:
        return [g.grn_number for g in obj.grns.all()]


class CreatePurchaseBillSerializer(serializers.Serializer):
    purchase_order_id = serializers.UUIDField()
    grn_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1)
    supplier_invoice_number = serializers.CharField(max_length=80)
    supplier_invoice_date = serializers.DateField()
    due_date = serializers.DateField()
    additional_charges = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
