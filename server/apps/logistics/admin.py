from django.contrib import admin

from .models import DeliveryRoute, DeliveryTask, DeliveryTaskItem, ShipmentTrackingEvent

admin.site.register(DeliveryRoute)
admin.site.register(DeliveryTask)
admin.site.register(DeliveryTaskItem)
admin.site.register(ShipmentTrackingEvent)
