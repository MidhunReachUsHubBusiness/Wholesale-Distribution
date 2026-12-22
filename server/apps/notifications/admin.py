from django.contrib import admin

from .models import Notification


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ('title', 'tenant', 'category', 'read', 'created_at')
    list_filter = ('category', 'read')
    search_fields = ('title', 'description', 'tenant__name', 'source_event_type')
