from django.contrib import admin

from .models import StorageLocation, Warehouse

admin.site.register(Warehouse)
admin.site.register(StorageLocation)
