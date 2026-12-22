from django.contrib import admin

from .models import (
    Product,
    ProductActivityLog,
    ProductBrand,
    ProductCategory,
    ProductVariant,
    UnitConversionRule,
    UnitOfMeasurement,
)

admin.site.register(ProductCategory)
admin.site.register(ProductBrand)
admin.site.register(UnitOfMeasurement)
admin.site.register(Product)
admin.site.register(UnitConversionRule)
admin.site.register(ProductVariant)
admin.site.register(ProductActivityLog)
