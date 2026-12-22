from django.contrib import admin

from .models import AutomationExecution, AutomationRule, DomainEvent

admin.site.register(AutomationRule)
admin.site.register(AutomationExecution)
admin.site.register(DomainEvent)
