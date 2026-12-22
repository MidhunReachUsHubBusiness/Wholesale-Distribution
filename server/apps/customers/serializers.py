from decimal import Decimal

from rest_framework import serializers

from apps.suppliers.models import PARTY_TAX_REGIME_CHOICES, PAYMENT_TERMS_CHOICES
from apps.tenancy.serializers import _GSTIN_RE, _PAN_RE

from .models import (
    PRICE_LEVEL_CHOICES,
    Customer,
    CustomerGroup,
    CustomerProductDiscount,
)


class CustomerAddressInputSerializer(serializers.Serializer):
    address_line1 = serializers.CharField(max_length=255)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=100)
    district = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    state = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=32)
    country = serializers.CharField(max_length=100, default='India')


class CustomerProductDiscountInputSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    discount_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal('0.00'), max_value=Decimal('100.00'), default=Decimal('0.00')
    )
    custom_price = serializers.DecimalField(
        max_digits=18, decimal_places=2, min_value=Decimal('0.00'), required=False, allow_null=True, default=None
    )


class CustomerGroupSerializer(serializers.ModelSerializer):
    default_discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=False)
    customer_count = serializers.SerializerMethodField()

    class Meta:
        model = CustomerGroup
        fields = (
            'id',
            'tenant_id',
            'name',
            'description',
            'default_price_level',
            'default_discount_percent',
            'customer_count',
            'status',
            'created_at',
        )

    def get_customer_count(self, obj: CustomerGroup) -> int:
        if hasattr(obj, '_customer_count'):
            return int(obj._customer_count)
        return obj.customers.count()


class CustomerGroupWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    default_price_level = serializers.ChoiceField(choices=PRICE_LEVEL_CHOICES, default='Wholesale')
    default_discount_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal('0.00'), max_value=Decimal('100.00'), default=Decimal('0.00')
    )
    status = serializers.ChoiceField(choices=CustomerGroup.Status.choices, default=CustomerGroup.Status.ACTIVE)


class CustomerProductDiscountSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=False)
    custom_price = serializers.DecimalField(
        max_digits=18, decimal_places=2, coerce_to_string=False, allow_null=True
    )

    class Meta:
        model = CustomerProductDiscount
        fields = ('id', 'product_id', 'product_name', 'product_sku', 'discount_percent', 'custom_price')


class CustomerSerializer(serializers.ModelSerializer):
    group_name = serializers.SerializerMethodField()
    tax = serializers.SerializerMethodField()
    financial = serializers.SerializerMethodField()
    pricing = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = (
            'id',
            'tenant_id',
            'name',
            'code',
            'customer_type',
            'group_id',
            'group_name',
            'contact_person',
            'phone',
            'alternate_phone',
            'email',
            'billing_address',
            'shipping_same_as_billing',
            'shipping_address',
            'tax',
            'financial',
            'pricing',
            'status',
            'created_at',
            'updated_at',
        )

    def get_group_name(self, obj: Customer) -> str | None:
        return obj.group.name if obj.group else None

    def get_tax(self, obj: Customer) -> dict:
        return {
            'gstin': obj.gstin or None,
            'pan': obj.pan or None,
            'tax_registration_type': obj.tax_registration_type,
        }

    def get_financial(self, obj: Customer) -> dict:
        data = {
            'credit_limit': float(obj.credit_limit),
            'payment_terms': obj.payment_terms,
            'opening_balance': float(obj.opening_balance),
            'outstanding_balance': float(obj.outstanding_balance),
            'preferred_payment_method': obj.preferred_payment_method,
        }
        if obj.custom_payment_days is not None:
            data['custom_payment_days'] = obj.custom_payment_days
        return data

    def get_pricing(self, obj: Customer) -> dict:
        discounts = CustomerProductDiscountSerializer(obj.product_discounts.all(), many=True).data
        return {
            'default_price_level': obj.default_price_level,
            'discount_percent': float(obj.discount_percent),
            'price_rule_notes': obj.price_rule_notes or None,
            'product_discounts': discounts,
        }


class CustomerWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    code = serializers.CharField(max_length=40)
    customer_type = serializers.ChoiceField(choices=Customer.CustomerType.choices, default=Customer.CustomerType.RETAILER)
    group_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    contact_person = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=40)
    alternate_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    email = serializers.EmailField(required=False, allow_blank=True, default='')

    billing_address = CustomerAddressInputSerializer()
    shipping_same_as_billing = serializers.BooleanField(default=True)
    shipping_address = CustomerAddressInputSerializer(required=False)

    gstin = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    pan = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    tax_registration_type = serializers.ChoiceField(choices=PARTY_TAX_REGIME_CHOICES, default='Regular GST')

    credit_limit = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    payment_terms = serializers.ChoiceField(choices=PAYMENT_TERMS_CHOICES, default='30 days')
    custom_payment_days = serializers.IntegerField(min_value=0, max_value=3650, required=False, allow_null=True, default=None)
    opening_balance = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    preferred_payment_method = serializers.ChoiceField(choices=Customer.PaymentMethod.choices, default=Customer.PaymentMethod.BANK_TRANSFER)

    default_price_level = serializers.ChoiceField(choices=PRICE_LEVEL_CHOICES, default='Wholesale')
    discount_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal('0.00'), max_value=Decimal('100.00'), default=Decimal('0.00')
    )
    price_rule_notes = serializers.CharField(required=False, allow_blank=True, default='')
    product_discounts = CustomerProductDiscountInputSerializer(many=True, required=False, default=list)
    status = serializers.ChoiceField(choices=Customer.Status.choices, default=Customer.Status.ACTIVE)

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
        return attrs
