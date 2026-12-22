from django.contrib import admin

from .models import (
    GoodsReceiptNote,
    GrnItem,
    PurchaseBill,
    PurchaseBillItem,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseRequisition,
    RequisitionComment,
    RequisitionItem,
    SupplierQuotation,
    SupplierQuotationItem,
)

admin.site.register(PurchaseRequisition)
admin.site.register(RequisitionItem)
admin.site.register(RequisitionComment)
admin.site.register(SupplierQuotation)
admin.site.register(SupplierQuotationItem)
admin.site.register(PurchaseOrder)
admin.site.register(PurchaseOrderItem)
admin.site.register(GoodsReceiptNote)
admin.site.register(GrnItem)
admin.site.register(PurchaseBill)
admin.site.register(PurchaseBillItem)
