from decimal import Decimal

from django.db import models

from shared.utilities.models import TimeStampedModel


PAYMENT_TERMS_CHOICES = [
    ('Immediate', 'Immediate'),
    ('7 days', '7 days'),
    ('15 days', '15 days'),
    ('30 days', '30 days'),
    ('45 days', '45 days'),
    ('60 days', '60 days'),
    ('Custom', 'Custom'),
]

PARTY_TAX_REGIME_CHOICES = [
    ('Regular GST', 'Regular GST'),
    ('Composition Scheme', 'Composition Scheme'),
    ('Unregistered', 'Unregistered'),
    ('VAT / International', 'VAT / International'),
]


class Supplier(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='suppliers',
    )
    name = models.CharField(max_length=200)
    code = models.CharField(max_length=40)
    contact_person = models.CharField(max_length=150)
    phone = models.CharField(max_length=40)
    alternate_phone = models.CharField(max_length=40, blank=True, default='')
    email = models.EmailField(max_length=255, blank=True, default='')
    website = models.CharField(max_length=300, blank=True, default='')

    address_line1 = models.CharField(max_length=255)
    address_line2 = models.CharField(max_length=255, blank=True, default='')
    city = models.CharField(max_length=100)
    district = models.CharField(max_length=100, blank=True, default='')
    state = models.CharField(max_length=100)
    postal_code = models.CharField(max_length=32)
    country = models.CharField(max_length=100, default='India')

    gstin = models.CharField(max_length=32, blank=True, default='')
    pan = models.CharField(max_length=20, blank=True, default='')
    registration_number = models.CharField(max_length=80, blank=True, default='')
    tax_registration_type = models.CharField(
        max_length=40,
        choices=PARTY_TAX_REGIME_CHOICES,
        default='Regular GST',
    )

    payment_terms = models.CharField(
        max_length=24,
        choices=PAYMENT_TERMS_CHOICES,
        default='30 days',
    )
    custom_payment_days = models.PositiveIntegerField(null=True, blank=True)
    credit_limit = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    opening_balance = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    outstanding_balance = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    bank_name = models.CharField(max_length=140, blank=True, default='')
    account_number = models.CharField(max_length=64, blank=True, default='')
    ifsc_code = models.CharField(max_length=32, blank=True, default='')

    category = models.CharField(max_length=120, blank=True, default='General Wholesale')
    notes = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'suppliers_supplier'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'code'],
                name='uq_suppliers_tenant_code',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.code})'


class SupplierAttachment(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='supplier_attachments',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.CASCADE,
        related_name='attachments',
    )
    stored_file = models.ForeignKey(
        'core.StoredFile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supplier_links',
    )
    name = models.CharField(max_length=255)
    size_label = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        db_table = 'suppliers_attachment'
        ordering = ('-created_at',)


class SupplierProductLink(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='supplier_product_links',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.CASCADE,
        related_name='product_links',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.CASCADE,
        related_name='supplier_links',
    )
    supplier_product_code = models.CharField(max_length=80)
    purchase_price = models.DecimalField(max_digits=18, decimal_places=2)
    min_order_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('1.000'))
    lead_time_days = models.PositiveIntegerField(default=3)
    is_preferred = models.BooleanField(default=False)

    class Meta:
        db_table = 'suppliers_product_link'
        ordering = ('-is_preferred', 'purchase_price')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'supplier', 'product'],
                name='uq_suppliers_tenant_supplier_product',
            ),
        ]
