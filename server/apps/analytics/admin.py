from django.contrib import admin

from .models import CustomReportExport, ScheduledReportDefinition

admin.site.register(CustomReportExport)
admin.site.register(ScheduledReportDefinition)
