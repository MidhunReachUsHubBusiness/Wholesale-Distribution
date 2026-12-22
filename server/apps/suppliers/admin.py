from django.contrib import admin

from .models import Supplier, SupplierAttachment, SupplierProductLink

admin.site.register(Supplier)
admin.site.register(SupplierAttachment)
admin.site.register(SupplierProductLink)
