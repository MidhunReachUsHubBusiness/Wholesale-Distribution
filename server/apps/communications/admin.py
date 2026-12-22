from django.contrib import admin

from .models import (
    CommunicationChannelConfig,
    CommunicationLog,
    CustomerFollowUpTask,
    RecipientConsent,
)

admin.site.register(CommunicationChannelConfig)
admin.site.register(RecipientConsent)
admin.site.register(CommunicationLog)
admin.site.register(CustomerFollowUpTask)
