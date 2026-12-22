from django.contrib import admin

from .models import (
    CreditNote,
    DebitNote,
    PurchaseReturn,
    PurchaseReturnItem,
    ReplacementOrder,
    SalesReturn,
    SalesReturnItem,
)

admin.site.register(SalesReturn)
admin.site.register(SalesReturnItem)
admin.site.register(CreditNote)
admin.site.register(PurchaseReturn)
admin.site.register(PurchaseReturnItem)
admin.site.register(DebitNote)
admin.site.register(ReplacementOrder)
