from django.contrib import admin

from .models import (
    DispatchItem,
    DispatchRecord,
    PackingRecord,
    PaymentRecord,
    PickingItem,
    PickingList,
    SalesInvoice,
    SalesInvoiceItem,
    SalesOrder,
    SalesOrderItem,
    SalesQuotation,
    SalesQuotationItem,
)

admin.site.register(SalesQuotation)
admin.site.register(SalesQuotationItem)
admin.site.register(SalesOrder)
admin.site.register(SalesOrderItem)
admin.site.register(PickingList)
admin.site.register(PickingItem)
admin.site.register(PackingRecord)
admin.site.register(DispatchRecord)
admin.site.register(DispatchItem)
admin.site.register(SalesInvoice)
admin.site.register(SalesInvoiceItem)
admin.site.register(PaymentRecord)
