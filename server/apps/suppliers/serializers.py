from decimal import Decimal
import re

from rest_framework import serializers

from apps.tenancy.serializers import _GSTIN_RE, _PAN_RE

from .models import (
    PARTY_TAX_REGIME_CHOICES,
    PAYMENT_TERMS_CHOICES,
    Supplier,
    SupplierAttachment,
    SupplierProductLink,
)


class SupplierAttachmentSerializer(serializers.ModelSerializer):
    uploaded_at = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = SupplierAttachment
        fields = ('id', 'name', 'size_label', 'uploaded_at')


class SupplierSerializer(serializers.ModelSerializer):
    address = serializers.SerializerMethodField()
    tax = serializers.SerializerMethodField()
    financial = serializers.SerializerMethodField()
    attachments = SupplierAttachmentSerializer(many=True, read_only=True)
    supplied_product_count = serializers.SerializerMethodField()

    class Meta:
        model = Supplier
        fields = (
            'id',
            'tenant_id',
            'name',
            'code',
            'contact_person',
            'phone',
            'alternate_phone',
            'email',
            'website',
            'address',
            'tax',
            'financial',
            'category',
            'notes',
            'attachments',
            'status',
            'supplied_product_count',
            'created_at',
            'updated_at',
        )

    def get_address(self, obj: Supplier) -> dict:
        data = {
            'address_line1': obj.address_line1,
            'city': obj.city,
            'state': obj.state,
            'postal_code': obj.postal_code,
            'country': obj.country,
        }
        if obj.address_line2:
            data['address_line2'] = obj.address_line2
        if obj.district:
            data['district'] = obj.district
        return data

    def get_tax(self, obj: Supplier) -> dict:
        return {
            'gstin': obj.gstin or None,
            'pan': obj.pan or None,
            'registration_number': obj.registration_number or None,
            'tax_registration_type': obj.tax_registration_type,
        }

    def get_financial(self, obj: Supplier) -> dict:
        data = {
            'payment_terms': obj.payment_terms,
            'credit_limit': float(obj.credit_limit),
            'opening_balance': float(obj.opening_balance),
            'outstanding_balance': float(obj.outstanding_balance),
        }
        if obj.custom_payment_days is not None:
            data['custom_payment_days'] = obj.custom_payment_days
        if obj.bank_name:
            data['bank_name'] = obj.bank_name
        if obj.account_number:
            data['account_number'] = obj.account_number
        if obj.ifsc_code:
            data['ifsc_code'] = obj.ifsc_code
        return data

    def get_supplied_product_count(self, obj: Supplier) -> int:
        if hasattr(obj, '_supplied_product_count'):
            return int(obj._supplied_product_count)
        return obj.product_links.count()


class SupplierWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    code = serializers.CharField(max_length=40)
    contact_person = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=40)
    alternate_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    website = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')

    address_line1 = serializers.CharField(max_length=255)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=100)
    district = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    state = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=32)
    country = serializers.CharField(max_length=100, default='India')

    gstin = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    pan = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    registration_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    tax_registration_type = serializers.ChoiceField(
        choices=PARTY_TAX_REGIME_CHOICES,
        default='Regular GST',
    )

    payment_terms = serializers.ChoiceField(choices=PAYMENT_TERMS_CHOICES, default='30 days')
    custom_payment_days = serializers.IntegerField(min_value=0, max_value=3650, required=False, allow_null=True, default=None)
    credit_limit = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    opening_balance = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    bank_name = serializers.CharField(max_length=140, required=False, allow_blank=True, default='')
    account_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    ifsc_code = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')

    category = serializers.CharField(max_length=120, required=False, allow_blank=True, default='General Wholesale')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    attachments = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    status = serializers.ChoiceField(choices=Supplier.Status.choices, default=Supplier.Status.ACTIVE)

    def validate(self, attrs: dict) -> dict:
        gstin = str(attrs.get('gstin') or '').strip().upper()
        pan = str(attrs.get('pan') or '').strip().upper()
        if 'gstin' in attrs:
            attrs['gstin'] = gstin
        if 'pan' in attrs:
            attrs['pan'] = pan
        if gstin and not _GSTIN_RE.match(gstin):
            raise serializers.ValidationError({'gstin': 'Invalid 15-character GSTIN format.'})
        if pan and not _PAN_RE.match(pan):
            raise serializers.ValidationError({'pan': 'Invalid 10-character PAN format.'})
        website = str(attrs.get('website') or '').strip()
        if website and not re.match(r'^https?://', website, re.IGNORECASE):
            raise serializers.ValidationError({'website': 'Website must start with http:// or https://.'})
        return attrs


class SupplierProductLinkSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_order_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = SupplierProductLink
        fields = (
            'id',
            'tenant_id',
            'supplier_id',
            'supplier_name',
            'product_id',
            'product_name',
            'product_sku',
            'supplier_product_code',
            'purchase_price',
            'min_order_quantity',
            'lead_time_days',
            'is_preferred',
            'updated_at',
        )


class AssociateSupplierProductSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    supplier_product_code = serializers.CharField(max_length=80)
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    min_order_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.001'), default=Decimal('1.000'))
    lead_time_days = serializers.IntegerField(min_value=0, max_value=3650, default=3)
    is_preferred = serializers.BooleanField(default=False)
