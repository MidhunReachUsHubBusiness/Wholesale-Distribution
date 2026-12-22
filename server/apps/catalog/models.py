from decimal import Decimal

from django.db import models
from django.db.models import Q

from shared.utilities.models import TimeStampedModel


class ProductCategory(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='product_categories',
    )
    name = models.CharField(max_length=140)
    parent = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='subcategories',
    )
    description = models.TextField(blank=True, default='')
    image_url = models.CharField(max_length=1000, blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'catalog_category'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name', 'parent'],
                name='uq_catalog_category_tenant_name_parent',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class ProductBrand(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='product_brands',
    )
    name = models.CharField(max_length=140)
    description = models.TextField(blank=True, default='')
    logo_url = models.CharField(max_length=1000, blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'catalog_brand'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_catalog_brand_tenant_name',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class UnitOfMeasurement(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='units',
    )
    name = models.CharField(max_length=100)
    short_name = models.CharField(max_length=24)
    base_unit = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='derived_units',
    )
    conversion_factor = models.DecimalField(
        max_digits=14,
        decimal_places=4,
        default=Decimal('1.0000'),
    )
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = 'catalog_unit'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_catalog_unit_tenant_name',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.short_name})'


class Product(TimeStampedModel):
    class ProductType(models.TextChoices):
        STANDARD = 'standard', 'Standard'
        VARIANT = 'variant', 'Variant'
        SERVICE = 'service', 'Service'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'
        ARCHIVED = 'archived', 'Archived'

    class TaxType(models.TextChoices):
        GST = 'GST', 'GST'
        EXEMPT = 'Exempt', 'Exempt'
        NIL_RATED = 'Nil Rated', 'Nil Rated'

    GST_RATE_CHOICES = [
        (0, '0%'),
        (5, '5%'),
        (12, '12%'),
        (18, '18%'),
        (28, '28%'),
    ]

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='products',
    )
    name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True, default='')
    description = models.TextField(blank=True, default='')
    image_url = models.CharField(max_length=1000, blank=True, default='')
    product_type = models.CharField(
        max_length=16,
        choices=ProductType.choices,
        default=ProductType.STANDARD,
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    category = models.ForeignKey(
        ProductCategory,
        on_delete=models.PROTECT,
        related_name='products',
    )
    subcategory = models.ForeignKey(
        ProductCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='subcategory_products',
    )
    brand = models.ForeignKey(
        ProductBrand,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='products',
    )
    tags = models.JSONField(default=list, blank=True)
    primary_unit = models.ForeignKey(
        UnitOfMeasurement,
        on_delete=models.PROTECT,
        related_name='products',
    )
    purchase_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    wholesale_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    retail_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    min_selling_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    mrp = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    tax_type = models.CharField(
        max_length=16,
        choices=TaxType.choices,
        default=TaxType.GST,
    )
    gst_rate = models.PositiveSmallIntegerField(choices=GST_RATE_CHOICES, default=18)
    has_variants = models.BooleanField(default=False)
    track_inventory = models.BooleanField(default=True)
    track_batch_expiry = models.BooleanField(default=False)
    min_stock_level = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    reorder_level = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    preferred_supplier = models.ForeignKey(
        'suppliers.Supplier',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='preferred_products',
    )

    class Meta:
        db_table = 'catalog_product'
        ordering = ('-created_at', 'name')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'sku'],
                name='uq_catalog_product_tenant_sku',
            ),
            models.UniqueConstraint(
                fields=['tenant', 'barcode'],
                condition=~Q(barcode=''),
                name='uq_catalog_product_tenant_barcode_nonempty',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.sku})'


class UnitConversionRule(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='unit_conversion_rules',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name='unit_conversions',
    )
    from_unit = models.ForeignKey(
        UnitOfMeasurement,
        on_delete=models.PROTECT,
        related_name='conversion_sources',
    )
    to_unit = models.ForeignKey(
        UnitOfMeasurement,
        on_delete=models.PROTECT,
        related_name='conversion_targets',
    )
    factor = models.DecimalField(max_digits=14, decimal_places=4)

    class Meta:
        db_table = 'catalog_unit_conversion_rule'


class ProductVariant(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='product_variants',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name='variants',
    )
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True, default='')
    name = models.CharField(max_length=160)
    attributes = models.JSONField(default=dict, blank=True)
    purchase_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    selling_price = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    stock_tracking_ref = models.CharField(max_length=80, blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
    )

    class Meta:
        db_table = 'catalog_product_variant'
        ordering = ('sku',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'sku'],
                name='uq_catalog_variant_tenant_sku',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.product.name} - {self.name}'


class ProductActivityLog(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='product_activities',
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name='activities',
    )
    action = models.CharField(max_length=120)
    actor_name = models.CharField(max_length=160)
    details = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'catalog_product_activity'
        ordering = ('-created_at',)
