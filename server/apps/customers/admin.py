from django.contrib import admin

from .models import Customer, CustomerGroup, CustomerProductDiscount

admin.site.register(CustomerGroup)
admin.site.register(Customer)
admin.site.register(CustomerProductDiscount)
