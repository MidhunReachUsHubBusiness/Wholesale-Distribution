from decimal import Decimal

from django.db import models

from apps.suppliers.models import PARTY_TAX_REGIME_CHOICES, PAYMENT_TERMS_CHOICES
from shared.utilities.models import TimeStampedModel


PRICE_LEVEL_CHOICES = [
    ('Wholesale', 'Wholesale'),
    ('Retail', 'Retail'),
    ('Distributor', 'Distributor'),
    ('Custom', 'Custom'),
]


class CustomerGroup(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='customer_groups',
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    default_price_level = models.CharField(
        max_length=24,
        choices=PRICE_LEVEL_CHOICES,
        default='Wholesale',
    )
    default_discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'customers_group'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_customers_group_tenant_name',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class Customer(TimeStampedModel):
    class CustomerType(models.TextChoices):
        RETAILER = 'Retailer', 'Retailer'
        WHOLESALER = 'Wholesaler', 'Wholesaler'
        DISTRIBUTOR = 'Distributor', 'Distributor'
        DEALER = 'Dealer', 'Dealer'
        INDIVIDUAL = 'Individual', 'Individual'
        OTHER = 'Other', 'Other'

    class PaymentMethod(models.TextChoices):
        BANK_TRANSFER = 'Bank Transfer', 'Bank Transfer'
        UPI = 'UPI', 'UPI'
        CHEQUE = 'Cheque', 'Cheque'
        CREDIT_TERMS = 'Credit Terms', 'Credit Terms'
        CASH = 'Cash', 'Cash'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='customers',
    )
    name = models.CharField(max_length=200)
    code = models.CharField(max_length=40)
    customer_type = models.CharField(
        max_length=24,
        choices=CustomerType.choices,
        default=CustomerType.RETAILER,
    )
    group = models.ForeignKey(
        CustomerGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='customers',
    )
    contact_person = models.CharField(max_length=150)
    phone = models.CharField(max_length=40)
    alternate_phone = models.CharField(max_length=40, blank=True, default='')
    email = models.EmailField(max_length=255, blank=True, default='')

    billing_address = models.JSONField(default=dict)
    shipping_same_as_billing = models.BooleanField(default=True)
    shipping_address = models.JSONField(default=dict)

    gstin = models.CharField(max_length=32, blank=True, default='')
    pan = models.CharField(max_length=20, blank=True, default='')
    tax_registration_type = models.CharField(
        max_length=40,
        choices=PARTY_TAX_REGIME_CHOICES,
        default='Regular GST',
    )

    credit_limit = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    payment_terms = models.CharField(
        max_length=24,
        choices=PAYMENT_TERMS_CHOICES,
        default='30 days',
    )
    custom_payment_days = models.PositiveIntegerField(null=True, blank=True)
    opening_balance = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    outstanding_balance = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal('0.00'))
    preferred_payment_method = models.CharField(
        max_length=32,
        choices=PaymentMethod.choices,
        default=PaymentMethod.BANK_TRANSFER,
    )

    default_price_level = models.CharField(
        max_length=24,
        choices=PRICE_LEVEL_CHOICES,
        default='Wholesale',
    )
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    price_rule_notes = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'customers_customer'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'code'],
                name='uq_customers_tenant_code',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.code})'


class CustomerProductDiscount(TimeStampedModel):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='customer_product_discounts',
    )
    customer = models.ForeignKey(
        Customer,
        on_delete=models.CASCADE,
        related_name='product_discounts',
    )
    product = models.ForeignKey(
        'catalog.Product',
        on_delete=models.CASCADE,
        related_name='customer_discounts',
    )
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    custom_price = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
    )

    class Meta:
        db_table = 'customers_product_discount'
        ordering = ('product__name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'customer', 'product'],
                name='uq_customers_tenant_customer_product',
            ),
        ]
