from django.db import models
from django.db.models import Q

from shared.utilities.models import TimeStampedModel


class Warehouse(TimeStampedModel):
    class WarehouseType(models.TextChoices):
        MAIN = 'Main', 'Main'
        REGIONAL = 'Regional', 'Regional'
        DISTRIBUTION_CENTRE = 'Distribution Centre', 'Distribution Centre'
        RETAIL_STORE = 'Retail Store', 'Retail Store'
        OTHER = 'Other', 'Other'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='warehouses',
    )
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=40)
    warehouse_type = models.CharField(
        max_length=32,
        choices=WarehouseType.choices,
        default=WarehouseType.MAIN,
    )
    description = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    contact_person = models.CharField(max_length=150)
    phone = models.CharField(max_length=40)
    email = models.EmailField(max_length=255, blank=True, default='')
    address_line1 = models.CharField(max_length=255)
    address_line2 = models.CharField(max_length=255, blank=True, default='')
    city = models.CharField(max_length=100)
    district = models.CharField(max_length=100, blank=True, default='')
    state = models.CharField(max_length=100)
    postal_code = models.CharField(max_length=32)
    country = models.CharField(max_length=100, default='India')
    manager_employee = models.ForeignKey(
        'tenancy.BusinessMembership',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='managed_warehouses',
    )
    assigned_employees = models.ManyToManyField(
        'tenancy.BusinessMembership',
        blank=True,
        related_name='assigned_warehouses',
    )
    is_default = models.BooleanField(default=False)
    storage_capacity = models.CharField(max_length=120, blank=True, default='')
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'warehouses_warehouse'
        ordering = ('name',)
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'code'],
                name='uq_warehouses_tenant_code',
            ),
            models.UniqueConstraint(
                fields=['tenant'],
                condition=Q(is_default=True),
                name='uq_warehouses_single_default_per_tenant',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.code})'


class StorageLocation(TimeStampedModel):
    class Level(models.TextChoices):
        ZONE = 'zone', 'Zone'
        RACK = 'rack', 'Rack'
        SHELF = 'shelf', 'Shelf'
        BIN = 'bin', 'Bin'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='storage_locations',
    )
    warehouse = models.ForeignKey(
        Warehouse,
        on_delete=models.CASCADE,
        related_name='locations',
    )
    parent = models.ForeignKey(
        'self',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='children',
    )
    level = models.CharField(max_length=16, choices=Level.choices)
    name = models.CharField(max_length=120)
    code = models.CharField(max_length=40)
    capacity_notes = models.CharField(max_length=255, blank=True, default='')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    full_path = models.CharField(max_length=400, blank=True, default='')

    class Meta:
        db_table = 'warehouses_storage_location'
        ordering = ('warehouse__name', 'full_path')
        constraints = [
            models.UniqueConstraint(
                fields=['warehouse', 'code'],
                name='uq_warehouses_location_code_per_warehouse',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.warehouse.code}: {self.full_path or self.name}'
