from decimal import Decimal

from rest_framework import serializers

from .models import (
    Product,
    ProductActivityLog,
    ProductBrand,
    ProductCategory,
    ProductVariant,
    UnitConversionRule,
    UnitOfMeasurement,
)


def _reject_base64_image(value: str, field_name: str) -> str:
    clean = str(value or '').strip()
    if clean.lower().startswith('data:'):
        raise serializers.ValidationError(
            'Upload image via File Storage API rather than embedding Base64 data URIs.'
        )
    return clean


class ProductCategorySerializer(serializers.ModelSerializer):
    parent_name = serializers.SerializerMethodField()
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = ProductCategory
        fields = (
            'id',
            'tenant_id',
            'name',
            'parent_id',
            'parent_name',
            'description',
            'image_url',
            'status',
            'product_count',
            'created_at',
        )

    def get_parent_name(self, obj: ProductCategory) -> str | None:
        return obj.parent.name if obj.parent else None

    def get_product_count(self, obj: ProductCategory) -> int:
        if hasattr(obj, '_product_count'):
            return int(obj._product_count)
        return obj.products.count() + obj.subcategory_products.count()


class CategoryWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=140)
    parent_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    image_url = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(choices=ProductCategory.Status.choices, default=ProductCategory.Status.ACTIVE)

    def validate_image_url(self, value: str) -> str:
        return _reject_base64_image(value, 'image_url')


class ProductBrandSerializer(serializers.ModelSerializer):
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = ProductBrand
        fields = (
            'id',
            'tenant_id',
            'name',
            'description',
            'logo_url',
            'status',
            'product_count',
            'created_at',
        )

    def get_product_count(self, obj: ProductBrand) -> int:
        if hasattr(obj, '_product_count'):
            return int(obj._product_count)
        return obj.products.count()


class BrandWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=140)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    logo_url = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(choices=ProductBrand.Status.choices, default=ProductBrand.Status.ACTIVE)

    def validate_logo_url(self, value: str) -> str:
        return _reject_base64_image(value, 'logo_url')


class UnitOfMeasurementSerializer(serializers.ModelSerializer):
    base_unit_name = serializers.SerializerMethodField()
    conversion_factor = serializers.DecimalField(max_digits=14, decimal_places=4, coerce_to_string=False)

    class Meta:
        model = UnitOfMeasurement
        fields = (
            'id',
            'tenant_id',
            'name',
            'short_name',
            'base_unit_id',
            'base_unit_name',
            'conversion_factor',
            'is_system',
            'is_active',
            'created_at',
        )

    def get_base_unit_name(self, obj: UnitOfMeasurement) -> str | None:
        return obj.base_unit.name if obj.base_unit else None


class UnitWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    short_name = serializers.CharField(max_length=24)
    base_unit_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    conversion_factor = serializers.DecimalField(
        max_digits=14, decimal_places=4, min_value=Decimal('0.0001'), default=Decimal('1.0000')
    )
    is_active = serializers.BooleanField(default=True)


class UnitConversionRuleInputSerializer(serializers.Serializer):
    id = serializers.UUIDField(required=False)
    from_unit_id = serializers.UUIDField()
    to_unit_id = serializers.UUIDField()
    factor = serializers.DecimalField(max_digits=14, decimal_places=4, min_value=Decimal('0.0001'))


class UnitConversionRuleSerializer(serializers.ModelSerializer):
    from_unit_name = serializers.CharField(source='from_unit.name', read_only=True)
    to_unit_name = serializers.CharField(source='to_unit.name', read_only=True)
    factor = serializers.DecimalField(max_digits=14, decimal_places=4, coerce_to_string=False)

    class Meta:
        model = UnitConversionRule
        fields = ('id', 'from_unit_id', 'from_unit_name', 'to_unit_id', 'to_unit_name', 'factor')


class ProductVariantInputSerializer(serializers.Serializer):
    id = serializers.UUIDField(required=False)
    sku = serializers.CharField(max_length=64)
    barcode = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    name = serializers.CharField(max_length=160)
    attributes = serializers.DictField(required=False, default=dict)
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    stock_tracking_ref = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(choices=ProductVariant.Status.choices, default=ProductVariant.Status.ACTIVE)


class ProductVariantSerializer(serializers.ModelSerializer):
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)

    class Meta:
        model = ProductVariant
        fields = (
            'id',
            'sku',
            'barcode',
            'name',
            'attributes',
            'purchase_price',
            'selling_price',
            'stock_tracking_ref',
            'status',
        )


class ProductActivitySerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductActivityLog
        fields = ('id', 'tenant_id', 'product_id', 'action', 'actor_name', 'details', 'created_at')


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    subcategory_name = serializers.SerializerMethodField()
    brand_name = serializers.SerializerMethodField()
    primary_unit_name = serializers.CharField(source='primary_unit.name', read_only=True)
    unit_conversions = UnitConversionRuleSerializer(many=True, read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    preferred_supplier_name = serializers.SerializerMethodField()
    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    wholesale_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    retail_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    mrp = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=False)
    min_stock_level = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    reorder_level = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    total_available_stock = serializers.SerializerMethodField()
    stock_availability = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = (
            'id',
            'tenant_id',
            'name',
            'sku',
            'barcode',
            'description',
            'image_url',
            'product_type',
            'status',
            'category_id',
            'category_name',
            'subcategory_id',
            'subcategory_name',
            'brand_id',
            'brand_name',
            'tags',
            'primary_unit_id',
            'primary_unit_name',
            'unit_conversions',
            'purchase_price',
            'wholesale_price',
            'retail_price',
            'min_selling_price',
            'mrp',
            'tax_type',
            'gst_rate',
            'has_variants',
            'variants',
            'track_inventory',
            'track_batch_expiry',
            'min_stock_level',
            'reorder_level',
            'preferred_supplier_id',
            'preferred_supplier_name',
            'total_available_stock',
            'stock_availability',
            'created_at',
            'updated_at',
        )

    def get_subcategory_name(self, obj: Product) -> str | None:
        return obj.subcategory.name if obj.subcategory else None

    def get_brand_name(self, obj: Product) -> str | None:
        return obj.brand.name if obj.brand else None

    def get_preferred_supplier_name(self, obj: Product) -> str | None:
        return obj.preferred_supplier.name if obj.preferred_supplier else None

    def get_total_available_stock(self, obj: Product) -> float | None:
        if not obj.track_inventory:
            return None
        total = sum(float(s.available_quantity) for s in obj.inventory_stocks.all())
        return round(total, 3)

    def get_stock_availability(self, obj: Product) -> str:
        if not obj.track_inventory:
            return 'not_tracked'
        total = Decimal('0.000')
        for s in obj.inventory_stocks.all():
            total += s.available_quantity
        if total <= Decimal('0.000'):
            return 'out_of_stock'
        if total <= obj.reorder_level:
            return 'low_stock'
        return 'in_stock'


class ProductWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=220)
    sku = serializers.CharField(max_length=64)
    barcode = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    description = serializers.CharField(required=False, allow_blank=True, default='')
    image_url = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    product_type = serializers.ChoiceField(choices=Product.ProductType.choices, default=Product.ProductType.STANDARD)
    status = serializers.ChoiceField(choices=Product.Status.choices, default=Product.Status.ACTIVE)
    category_id = serializers.UUIDField()
    subcategory_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    brand_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    tags = serializers.ListField(child=serializers.CharField(max_length=40), required=False, default=list)
    primary_unit_id = serializers.UUIDField()
    unit_conversions = UnitConversionRuleInputSerializer(many=True, required=False, default=list)

    purchase_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    wholesale_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    retail_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    min_selling_price = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))
    mrp = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'))

    tax_type = serializers.ChoiceField(choices=Product.TaxType.choices, default=Product.TaxType.GST)
    gst_rate = serializers.ChoiceField(choices=Product.GST_RATE_CHOICES, default=18)
    has_variants = serializers.BooleanField(default=False)
    variants = ProductVariantInputSerializer(many=True, required=False, default=list)
    track_inventory = serializers.BooleanField(default=True)
    track_batch_expiry = serializers.BooleanField(default=False)
    min_stock_level = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'), default=Decimal('0.000'))
    reorder_level = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'), default=Decimal('0.000'))
    preferred_supplier_id = serializers.UUIDField(required=False, allow_null=True, default=None)

    opening_stock = serializers.DecimalField(
        max_digits=14, decimal_places=3, min_value=Decimal('0.000'), required=False, allow_null=True, default=None
    )
    opening_warehouse_id = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_image_url(self, value: str) -> str:
        return _reject_base64_image(value, 'image_url')

    def validate(self, attrs: dict) -> dict:
        if 'min_selling_price' in attrs and 'wholesale_price' in attrs:
            if attrs['min_selling_price'] > attrs['wholesale_price']:
                raise serializers.ValidationError(
                    {'min_selling_price': 'Minimum selling price cannot exceed wholesale price.'}
                )
        return attrs


class BulkProductStatusSerializer(serializers.Serializer):
    product_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1)
    status = serializers.ChoiceField(choices=Product.Status.choices)
