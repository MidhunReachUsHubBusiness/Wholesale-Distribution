from django.contrib import admin

from .models import (
    InventoryBatch,
    InventoryCostLayer,
    InventoryStock,
    LowStockRequisitionRecord,
    StockMovement,
    StockTransfer,
)

admin.site.register(InventoryStock)
admin.site.register(InventoryCostLayer)
admin.site.register(StockMovement)
admin.site.register(StockTransfer)
admin.site.register(InventoryBatch)
admin.site.register(LowStockRequisitionRecord)
