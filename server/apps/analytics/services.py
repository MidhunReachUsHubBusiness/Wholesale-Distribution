import csv
from datetime import date, timedelta
from decimal import Decimal
import io
import json
import math

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.utils import timezone

from apps.automation.models import AutomationExecution
from apps.catalog.models import Product
from apps.core.services import (
    next_document_number,
    resolve_accessible_file_url,
    upload_tenant_file_record,
)
from apps.customers.models import Customer
from apps.finance.models import JournalEntry
from apps.finance.posting import minor_to_str
from apps.finance.reports import build_finance_dashboard, build_financial_statements
from apps.inventory.models import InventoryBatch, InventoryCostLayer, InventoryStock
from apps.inventory.services import to_minor
from apps.logistics.models import DeliveryTask
from apps.purchasing.models import GoodsReceiptNote, PurchaseBill, PurchaseOrder
from apps.returns.models import CreditNote, DebitNote
from apps.sales.models import PickingList, DispatchRecord, PaymentRecord, SalesInvoice, SalesOrder, SalesQuotation
from apps.suppliers.models import Supplier
from apps.tenancy.models import Tenant
from apps.warehouses.models import Warehouse
from shared.exceptions import AppBaseException

from .models import CustomReportExport, ScheduledReportDefinition

MAX_CUSTOM_REPORT_ROWS = 1000

CUSTOM_REPORT_DATASETS: tuple[dict, ...] = (
    {
        'id': 'sales_orders',
        'label': 'Sales Orders Register',
        'description': 'Wholesale sales order bookings, fulfilment progress, and order totals.',
        'required_permission': 'sales.view',
        'default_columns': ['orderNumber', 'orderDate', 'customerName', 'warehouseName', 'status', 'grandTotal'],
        'statuses': ['draft', 'confirmed', 'picking', 'packing', 'dispatched', 'delivered', 'cancelled'],
        'fields': [
            {'key': 'orderNumber', 'label': 'Order #', 'data_type': 'string'},
            {'key': 'orderDate', 'label': 'Order Date', 'data_type': 'date'},
            {'key': 'customerName', 'label': 'Customer', 'data_type': 'string'},
            {'key': 'warehouseName', 'label': 'Warehouse', 'data_type': 'string'},
            {'key': 'totalQuantity', 'label': 'Ordered Qty', 'data_type': 'number'},
            {'key': 'dispatchedQuantity', 'label': 'Dispatched Qty', 'data_type': 'number'},
            {'key': 'status', 'label': 'Status', 'data_type': 'string'},
            {'key': 'paymentStatus', 'label': 'Payment Status', 'data_type': 'string'},
            {'key': 'grandTotal', 'label': 'Grand Total', 'data_type': 'currency'},
        ],
    },
    {
        'id': 'sales_invoices',
        'label': 'Sales Tax Invoices',
        'description': 'Customer invoices with GST totals, collections, and outstanding receivables.',
        'required_permission': 'sales.view',
        'default_columns': ['invoiceNumber', 'invoiceDate', 'dueDate', 'customerName', 'status', 'grandTotal', 'outstandingAmount'],
        'statuses': ['draft', 'issued', 'partially_paid', 'paid', 'overdue', 'cancelled', 'credited'],
        'fields': [
            {'key': 'invoiceNumber', 'label': 'Invoice #', 'data_type': 'string'},
            {'key': 'orderNumber', 'label': 'Sales Order #', 'data_type': 'string'},
            {'key': 'invoiceDate', 'label': 'Invoice Date', 'data_type': 'date'},
            {'key': 'dueDate', 'label': 'Due Date', 'data_type': 'date'},
            {'key': 'customerName', 'label': 'Customer', 'data_type': 'string'},
            {'key': 'taxableValue', 'label': 'Taxable Value', 'data_type': 'currency'},
            {'key': 'grandTotal', 'label': 'Grand Total', 'data_type': 'currency'},
            {'key': 'paidAmount', 'label': 'Paid Amount', 'data_type': 'currency'},
            {'key': 'outstandingAmount', 'label': 'Outstanding', 'data_type': 'currency'},
            {'key': 'status', 'label': 'Status', 'data_type': 'string'},
        ],
    },
    {
        'id': 'purchase_orders',
        'label': 'Purchase Orders Register',
        'description': 'Supplier purchase orders, expected dates, received quantities, and spend.',
        'required_permission': 'purchases.view',
        'default_columns': ['poNumber', 'orderDate', 'expectedDeliveryDate', 'supplierName', 'status', 'grandTotal'],
        'statuses': ['draft', 'approved', 'sent_to_supplier', 'confirmed', 'partially_received', 'fully_received', 'cancelled'],
        'fields': [
            {'key': 'poNumber', 'label': 'PO #', 'data_type': 'string'},
            {'key': 'orderDate', 'label': 'Order Date', 'data_type': 'date'},
            {'key': 'expectedDeliveryDate', 'label': 'Expected Date', 'data_type': 'date'},
            {'key': 'supplierName', 'label': 'Supplier', 'data_type': 'string'},
            {'key': 'destinationWarehouseName', 'label': 'Warehouse', 'data_type': 'string'},
            {'key': 'totalOrderedQuantity', 'label': 'Ordered Qty', 'data_type': 'number'},
            {'key': 'totalReceivedQuantity', 'label': 'Received Qty', 'data_type': 'number'},
            {'key': 'grandTotal', 'label': 'Grand Total', 'data_type': 'currency'},
            {'key': 'status', 'label': 'Status', 'data_type': 'string'},
        ],
    },
    {
        'id': 'inventory_stock',
        'label': 'Warehouse Inventory Valuation',
        'description': 'Stock quantities across warehouses priced using live WAC.',
        'required_permission': 'inventory.view',
        'default_columns': ['sku', 'productName', 'warehouseName', 'availableQuantity', 'reservedQuantity', 'unitWacCost', 'stockValue'],
        'statuses': ['all'],
        'fields': [
            {'key': 'sku', 'label': 'SKU', 'data_type': 'string'},
            {'key': 'productName', 'label': 'Product Name', 'data_type': 'string'},
            {'key': 'warehouseName', 'label': 'Warehouse', 'data_type': 'string'},
            {'key': 'availableQuantity', 'label': 'Available Qty', 'data_type': 'number'},
            {'key': 'reservedQuantity', 'label': 'Reserved Qty', 'data_type': 'number'},
            {'key': 'damagedQuantity', 'label': 'Damaged Qty', 'data_type': 'number'},
            {'key': 'unitWacCost', 'label': 'Unit WAC', 'data_type': 'currency'},
            {'key': 'stockValue', 'label': 'Sellable Value', 'data_type': 'currency'},
        ],
    },
    {
        'id': 'deliveries',
        'label': 'Deliveries & POD Register',
        'description': 'Logistics delivery tasks, assigned staff, attempt counts, and POD statuses.',
        'required_permission': 'logistics.view',
        'default_columns': ['deliveryNumber', 'shipmentNumber', 'customerName', 'assignedEmployeeName', 'scheduledDate', 'status'],
        'statuses': ['pending_assignment', 'assigned', 'out_for_delivery', 'partially_delivered', 'rescheduled', 'failed', 'delivered', 'cancelled'],
        'fields': [
            {'key': 'deliveryNumber', 'label': 'Delivery #', 'data_type': 'string'},
            {'key': 'shipmentNumber', 'label': 'Shipment #', 'data_type': 'string'},
            {'key': 'orderNumber', 'label': 'Order #', 'data_type': 'string'},
            {'key': 'customerName', 'label': 'Customer', 'data_type': 'string'},
            {'key': 'assignedEmployeeName', 'label': 'Driver', 'data_type': 'string'},
            {'key': 'scheduledDate', 'label': 'Scheduled Date', 'data_type': 'date'},
            {'key': 'attemptCount', 'label': 'Attempts', 'data_type': 'number'},
            {'key': 'status', 'label': 'Status', 'data_type': 'string'},
        ],
    },
    {
        'id': 'general_ledger',
        'label': 'Posted General Ledger Journals',
        'description': 'Posted double-entry GL journal headers with balanced totals.',
        'required_permission': 'finance.view_reports',
        'default_columns': ['journalNumber', 'entryDate', 'sourceEventType', 'sourceDocumentNumber', 'totalDebit', 'status'],
        'statuses': ['posted', 'reversed'],
        'fields': [
            {'key': 'journalNumber', 'label': 'Journal #', 'data_type': 'string'},
            {'key': 'entryDate', 'label': 'Entry Date', 'data_type': 'date'},
            {'key': 'periodName', 'label': 'Fiscal Period', 'data_type': 'string'},
            {'key': 'sourceEventType', 'label': 'Source Event', 'data_type': 'string'},
            {'key': 'sourceDocumentNumber', 'label': 'Document #', 'data_type': 'string'},
            {'key': 'memo', 'label': 'Memo', 'data_type': 'string'},
            {'key': 'totalDebit', 'label': 'Total Dr/Cr', 'data_type': 'currency'},
            {'key': 'status', 'label': 'Status', 'data_type': 'string'},
        ],
    },
)


def _pct(num: float | int, den: float | int) -> float:
    if den <= 0:
        return 0.0
    return round((float(num) / float(den)) * 100.0, 1)


def _tenant_meta(tenant: Tenant) -> tuple[str, str]:
    return (tenant.currency or 'INR', tenant.timezone or 'Asia/Kolkata')


def _wac_map_for_tenant(tenant: Tenant) -> dict[tuple, int]:
    layers = InventoryCostLayer.objects.filter(tenant=tenant)
    out: dict[tuple, int] = {}
    for l in layers:
        out[(l.product_id, l.variant_id)] = int(l.unit_wac_minor or 0)
    return out


def build_sales_analytics(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    stmts = build_financial_statements(tenant, date_from=date_from, date_to=date_to)

    orders = list(
        SalesOrder.objects.filter(
            tenant=tenant,
            is_replacement_order=False,
            order_date__gte=date_from,
            order_date__lte=date_to,
        )
        .exclude(status=SalesOrder.Status.CANCELLED)
        .select_related('customer')
    )
    invoices = list(
        SalesInvoice.objects.filter(
            tenant=tenant,
            invoice_date__gte=date_from,
            invoice_date__lte=date_to,
        )
        .exclude(status__in=[SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED])
        .select_related('customer')
        .prefetch_related('items__product__category')
    )
    cns = list(
        CreditNote.objects.filter(
            tenant=tenant,
            issue_date__gte=date_from,
            issue_date__lte=date_to,
        ).exclude(status=CreditNote.Status.DRAFT)
    )
    quotes = SalesQuotation.objects.filter(tenant=tenant, quotation_date__gte=date_from, quotation_date__lte=date_to)
    q_tot = quotes.count()
    q_conv = quotes.filter(status=SalesQuotation.Status.CONVERTED).count()

    booked_minor = sum(to_minor(o.grand_total) for o in orders)
    cn_minor = sum(to_minor(c.grand_total) for c in cns)
    aov_minor = round(booked_minor / len(orders)) if orders else 0

    daily: dict[str, dict] = {}
    for o in orders:
        k = o.order_date.isoformat()
        cur = daily.setdefault(k, {'booked': 0, 'invoiced': 0})
        cur['booked'] += to_minor(o.grand_total)
    for inv in invoices:
        k = inv.invoice_date.isoformat()
        cur = daily.setdefault(k, {'booked': 0, 'invoiced': 0})
        cur['invoiced'] += to_minor(inv.grand_total)

    cat_map: dict[str, dict] = {}
    prod_map: dict[str, dict] = {}
    for inv in invoices:
        for it in inv.items.all():
            cat_name = it.product.category.name if it.product and it.product.category else 'Uncategorized'
            c_cur = cat_map.setdefault(cat_name, {'quantity': Decimal('0.000'), 'net_minor': 0})
            c_cur['quantity'] += it.quantity
            c_cur['net_minor'] += to_minor(it.taxable_value)

            p_id = str(it.product_id)
            p_cur = prod_map.setdefault(
                p_id,
                {'product_id': p_id, 'sku': it.sku, 'product_name': it.product_name, 'quantity': Decimal('0.000'), 'net_minor': 0},
            )
            p_cur['quantity'] += it.quantity
            p_cur['net_minor'] += to_minor(it.taxable_value)

    cust_map: dict[str, dict] = {}
    for o in orders:
        cid = str(o.customer_id)
        cur = cust_map.setdefault(
            cid,
            {'customer_id': cid, 'customer_name': o.customer.name, 'order_count': 0, 'booked': 0, 'invoiced': 0, 'outstanding': to_minor(o.customer.outstanding_balance)},
        )
        cur['order_count'] += 1
        cur['booked'] += to_minor(o.grand_total)
    for inv in invoices:
        cid = str(inv.customer_id)
        cur = cust_map.setdefault(
            cid,
            {'customer_id': cid, 'customer_name': inv.customer.name, 'order_count': 0, 'booked': 0, 'invoiced': 0, 'outstanding': to_minor(inv.customer.outstanding_balance)},
        )
        cur['invoiced'] += to_minor(inv.grand_total)

    return {
        'methodology': {
            'formula_note': 'Booked value sums non-cancelled Sales Orders (grandTotal); Invoiced Revenue uses Phase 4 posted GL revenue; SKU/category breakdown sums issued invoice line taxableValue.',
            'date_basis': f'orderDate / invoiceDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['sales_order != cancelled', 'sales_invoice issued/partially_paid/paid/overdue/credited'],
            'excluded_statuses': ['draft invoices', 'cancelled documents', 'replacement_order'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
        },
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'booked_order_count': len(orders),
        'booked_order_value': minor_to_str(booked_minor),
        'invoiced_revenue_gl': stmts['profit_and_loss']['total_revenue'],
        'credit_note_adjustments': minor_to_str(cn_minor),
        'average_order_value': minor_to_str(aov_minor),
        'quotation_conversion_rate_percent': _pct(q_conv, q_tot),
        'daily_series': [
            {
                'date': dt_k,
                'booked_value': float(minor_to_str(v['booked'])),
                'invoiced_value': float(minor_to_str(v['invoiced'])),
            }
            for dt_k, v in sorted(daily.items())
        ],
        'by_category': [
            {'category_name': k, 'quantity': float(v['quantity']), 'invoiced_net_value': minor_to_str(v['net_minor'])}
            for k, v in cat_map.items()
        ],
        'by_customer': [
            {
                'customer_id': c['customer_id'],
                'customer_name': c['customer_name'],
                'order_count': c['order_count'],
                'booked_value': minor_to_str(c['booked']),
                'invoiced_value': minor_to_str(c['invoiced']),
                'outstanding_balance': minor_to_str(c['outstanding']),
            }
            for c in sorted(cust_map.values(), key=lambda x: -x['booked'])
        ],
        'top_products': [
            {
                'product_id': p['product_id'],
                'sku': p['sku'],
                'product_name': p['product_name'],
                'quantity_sold': float(p['quantity']),
                'invoiced_net_value': minor_to_str(p['net_minor']),
            }
            for p in sorted(prod_map.values(), key=lambda x: -x['net_minor'])[:10]
        ],
    }


def build_purchasing_analytics(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    pos = list(
        PurchaseOrder.objects.filter(tenant=tenant, order_date__gte=date_from, order_date__lte=date_to)
        .exclude(status=PurchaseOrder.Status.CANCELLED)
        .select_related('supplier')
    )
    bills = list(
        PurchaseBill.objects.filter(tenant=tenant, supplier_invoice_date__gte=date_from, supplier_invoice_date__lte=date_to)
        .exclude(status__in=[PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED])
        .select_related('supplier')
    )
    dns = list(
        DebitNote.objects.filter(tenant=tenant, issue_date__gte=date_from, issue_date__lte=date_to)
        .exclude(status=DebitNote.Status.DRAFT)
    )
    grns = list(
        GoodsReceiptNote.objects.filter(tenant=tenant, received_date__gte=date_from, received_date__lte=date_to)
        .select_related('supplier')
    )

    po_minor = sum(to_minor(p.grand_total) for p in pos)
    bill_minor = sum(to_minor(b.grand_total) for b in bills)
    dn_minor = sum(to_minor(d.grand_total) for d in dns)

    acc_qty = Decimal('0.000')
    rej_qty = Decimal('0.000')
    sup_map: dict[str, dict] = {}
    for po in pos:
        sid = str(po.supplier_id)
        cur = sup_map.setdefault(
            sid,
            {'supplier_id': sid, 'supplier_name': po.supplier.name, 'po_count': 0, 'po_minor': 0, 'bill_minor': 0, 'acc': Decimal('0.000'), 'rej': Decimal('0.000')},
        )
        cur['po_count'] += 1
        cur['po_minor'] += to_minor(po.grand_total)
    for b in bills:
        sid = str(b.supplier_id)
        cur = sup_map.setdefault(
            sid,
            {'supplier_id': sid, 'supplier_name': b.supplier.name, 'po_count': 0, 'po_minor': 0, 'bill_minor': 0, 'acc': Decimal('0.000'), 'rej': Decimal('0.000')},
        )
        cur['bill_minor'] += to_minor(b.grand_total)
    for g in grns:
        acc_qty += g.total_accepted_quantity
        rej_qty += g.total_rejected_quantity
        sid = str(g.supplier_id)
        if sid in sup_map:
            sup_map[sid]['acc'] += g.total_accepted_quantity
            sup_map[sid]['rej'] += g.total_rejected_quantity

    return {
        'methodology': {
            'formula_note': 'Committed spend sums non-cancelled Purchase Orders; Billed spend sums recorded/paid Purchase Bills; GRN quality sums accepted vs rejected quantities.',
            'date_basis': f'orderDate / supplierInvoiceDate / receivedDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['PO != cancelled', 'Bills recorded/partially_paid/paid', 'Posted GRNs'],
            'excluded_statuses': ['cancelled POs/bills', 'draft bills'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
        },
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'po_count': len(pos),
        'committed_po_spend': minor_to_str(po_minor),
        'billed_spend': minor_to_str(bill_minor),
        'debit_note_adjustments': minor_to_str(dn_minor),
        'grn_accepted_units': float(acc_qty),
        'grn_rejected_units': float(rej_qty),
        'overall_rejection_rate_percent': _pct(rej_qty, acc_qty + rej_qty),
        'by_supplier': [
            {
                'supplier_id': s['supplier_id'],
                'supplier_name': s['supplier_name'],
                'po_count': s['po_count'],
                'committed_spend': minor_to_str(s['po_minor']),
                'billed_spend': minor_to_str(s['bill_minor']),
                'accepted_qty': float(s['acc']),
                'rejected_qty': float(s['rej']),
            }
            for s in sorted(sup_map.values(), key=lambda x: -x['po_minor'])
        ],
    }


def build_inventory_analytics(tenant: Tenant) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    wac_map = _wac_map_for_tenant(tenant)
    stocks = list(InventoryStock.objects.filter(tenant=tenant).select_related('product__category', 'warehouse'))
    batches = list(InventoryBatch.objects.filter(tenant=tenant))

    sellable = Decimal('0.000')
    reserved = Decimal('0.000')
    damaged = Decimal('0.000')
    total_val_minor = 0
    wh_map: dict[str, dict] = {}
    cat_map: dict[str, dict] = {}
    avail_by_prod: dict[str, Decimal] = {}

    for st in stocks:
        sell_qty = st.available_quantity + st.reserved_quantity
        wac = wac_map.get((st.product_id, st.variant_id), wac_map.get((st.product_id, None), to_minor(st.product.purchase_price)))
        val_minor = int((sell_qty * Decimal(wac)).to_integral_value())

        sellable += sell_qty
        reserved += st.reserved_quantity
        damaged += st.damaged_quantity
        total_val_minor += val_minor
        avail_by_prod[str(st.product_id)] = avail_by_prod.get(str(st.product_id), Decimal('0.000')) + st.available_quantity

        wid = str(st.warehouse_id)
        wc = wh_map.setdefault(
            wid,
            {'warehouse_id': wid, 'warehouse_name': st.warehouse.name, 'avail': Decimal('0.000'), 'res': Decimal('0.000'), 'dmg': Decimal('0.000'), 'val_minor': 0},
        )
        wc['avail'] += st.available_quantity
        wc['res'] += st.reserved_quantity
        wc['dmg'] += st.damaged_quantity
        wc['val_minor'] += val_minor

        cat_name = st.product.category.name if st.product.category else 'Uncategorized'
        cc = cat_map.setdefault(cat_name, {'sellable': Decimal('0.000'), 'val_minor': 0})
        cc['sellable'] += sell_qty
        cc['val_minor'] += val_minor

    active_prods = list(Product.objects.filter(tenant=tenant, track_inventory=True, status=Product.Status.ACTIVE))
    low_count = 0
    oos_count = 0
    for p in active_prods:
        avail = avail_by_prod.get(str(p.id), Decimal('0.000'))
        if avail <= Decimal('0.000'):
            oos_count += 1
        elif p.reorder_level > 0 and avail <= Decimal(str(p.reorder_level)):
            low_count += 1

    return {
        'methodology': {
            'formula_note': 'Inventory valuation uses Phase 2/4 Weighted Average Cost × physical sellable units (available + reserved), excluding damaged stock to tie to GL Inventory Asset 1200.',
            'date_basis': 'Current real-time inventory state snapshot',
            'included_statuses': ['active tracked products', 'all non-depleted batches'],
            'excluded_statuses': ['inactive/non-tracked service SKUs'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
            'limitation_note': 'Historical snapshot time-travel of daily inventory balance is not stored as daily snapshots.',
        },
        'tracked_sku_count': len(active_prods),
        'sellable_units': float(sellable),
        'reserved_units': float(reserved),
        'damaged_units': float(damaged),
        'total_wac_valuation': minor_to_str(total_val_minor),
        'low_stock_sku_count': low_count,
        'out_of_stock_sku_count': oos_count,
        'expiring_soon_batch_count': sum(1 for b in batches if b.status == InventoryBatch.Status.EXPIRING_SOON),
        'expired_batch_count': sum(1 for b in batches if b.status == InventoryBatch.Status.EXPIRED),
        'by_warehouse': [
            {
                'warehouse_id': w['warehouse_id'],
                'warehouse_name': w['warehouse_name'],
                'available_units': float(w['avail']),
                'reserved_units': float(w['res']),
                'damaged_units': float(w['dmg']),
                'wac_valuation': minor_to_str(w['val_minor']),
            }
            for w in wh_map.values()
        ],
        'by_category': [
            {'category_name': k, 'sellable_units': float(v['sellable']), 'wac_valuation': minor_to_str(v['val_minor'])}
            for k, v in cat_map.items()
        ],
    }


def build_warehouse_performance(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    warehouses = Warehouse.objects.filter(tenant=tenant)
    rows = []
    for wh in warehouses:
        picks = list(
            PickingList.objects.filter(
                tenant=tenant, warehouse=wh, created_at__date__gte=date_from, created_at__date__lte=date_to
            )
        )
        done_picks = [p for p in picks if p.status == PickingList.Status.COMPLETED and p.completed_at]
        hours = sum(
            max(0.0, (p.completed_at - p.created_at).total_seconds() / 3600.0)
            for p in done_picks
        )
        avg_hours = round(hours / len(done_picks), 1) if done_picks else 0.0

        dispatches_count = (
            DispatchRecord.objects.filter(
                tenant=tenant, warehouse=wh, dispatch_date__gte=date_from, dispatch_date__lte=date_to
            )
            .exclude(status=DispatchRecord.Status.CANCELLED)
            .count()
        )
        tasks = list(
            DeliveryTask.objects.filter(
                tenant=tenant, warehouse=wh, scheduled_date__gte=date_from, scheduled_date__lte=date_to
            ).exclude(status=DeliveryTask.Status.CANCELLED)
        )
        done_tasks = sum(1 for t in tasks if t.status == DeliveryTask.Status.DELIVERED)
        failed_tasks = sum(1 for t in tasks if t.status == DeliveryTask.Status.FAILED)

        rows.append(
            {
                'warehouse_id': str(wh.id),
                'warehouse_name': wh.name,
                'picking_lists_total': len(picks),
                'picking_completed_count': len(done_picks),
                'avg_picking_hours': avg_hours,
                'dispatches_total': dispatches_count,
                'deliveries_total': len(tasks),
                'deliveries_completed': done_tasks,
                'deliveries_failed': failed_tasks,
                'delivery_completion_rate_percent': _pct(done_tasks, len(tasks)),
            }
        )

    return {
        'methodology': {
            'formula_note': 'Average Picking Hours computes mean (completedAt - createdAt) over completed PickingLists; Delivery Completion Rate computes delivered / non-cancelled DeliveryTasks per warehouse.',
            'date_basis': f'Pick createdAt / dispatchDate / scheduledDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['all non-cancelled picking lists, dispatches, delivery tasks'],
            'excluded_statuses': ['cancelled dispatches and cancelled delivery tasks'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
        },
        'warehouses': rows,
    }


def build_customer_analytics(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    custs = list(Customer.objects.filter(tenant=tenant).select_related('group'))
    orders_by_cust: dict[str, list] = {}
    for o in SalesOrder.objects.filter(
        tenant=tenant, is_replacement_order=False, order_date__gte=date_from, order_date__lte=date_to
    ).exclude(status=SalesOrder.Status.CANCELLED):
        orders_by_cust.setdefault(str(o.customer_id), []).append(o)

    inv_by_cust: dict[str, int] = {}
    for inv in SalesInvoice.objects.filter(
        tenant=tenant, invoice_date__gte=date_from, invoice_date__lte=date_to
    ).exclude(status__in=[SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED]):
        cid = str(inv.customer_id)
        inv_by_cust[cid] = inv_by_cust.get(cid, 0) + to_minor(inv.grand_total)

    pay_by_cust: dict[str, int] = {}
    for p in PaymentRecord.objects.filter(
        tenant=tenant,
        direction=PaymentRecord.Direction.INBOUND_CUSTOMER,
        payment_date__gte=date_from,
        payment_date__lte=date_to,
    ):
        if p.customer_id:
            cid = str(p.customer_id)
            pay_by_cust[cid] = pay_by_cust.get(cid, 0) + to_minor(p.amount)

    cn_by_cust: dict[str, int] = {}
    for cn in CreditNote.objects.filter(
        tenant=tenant, issue_date__gte=date_from, issue_date__lte=date_to
    ).exclude(status=CreditNote.Status.DRAFT):
        cid = str(cn.customer_id)
        cn_by_cust[cid] = cn_by_cust.get(cid, 0) + to_minor(cn.grand_total)

    rows = []
    tot_ar_minor = 0
    near_limit = 0
    for c in custs:
        cid = str(c.id)
        c_orders = orders_by_cust.get(cid, [])
        out_minor = to_minor(c.outstanding_balance)
        lim_minor = to_minor(c.credit_limit)
        util = _pct(out_minor, lim_minor)
        if util >= 80.0:
            near_limit += 1
        tot_ar_minor += out_minor
        last_dt = max((o.order_date for o in c_orders), default=c.created_at.date())
        rows.append(
            {
                'customer_id': cid,
                'customer_code': c.code,
                'customer_name': c.name,
                'customer_group': c.group.name if c.group else 'Standard',
                'orders_count': len(c_orders),
                'invoiced_total': minor_to_str(inv_by_cust.get(cid, 0)),
                'collected_total': minor_to_str(pay_by_cust.get(cid, 0)),
                'credit_note_total': minor_to_str(cn_by_cust.get(cid, 0)),
                'outstanding_balance': minor_to_str(out_minor),
                'credit_limit': minor_to_str(lim_minor),
                'credit_utilization_percent': util,
                'last_order_date': last_dt.isoformat(),
            }
        )

    return {
        'methodology': {
            'formula_note': 'Outstanding balances sync from Phase 3/4 AR subledgers; period invoiced/collected sums non-cancelled posted transactions inside date range.',
            'date_basis': f'Transaction date in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['active/inactive customers', 'issued invoices', 'recorded payments'],
            'excluded_statuses': ['cancelled/draft invoices'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
            'limitation_note': 'Multi-year cohort LTV/churn modeling requires longer historical accrual windows.',
        },
        'total_customers': len(custs),
        'active_customers': sum(1 for c in custs if c.status == 'active'),
        'customers_with_orders_in_period': sum(1 for r in rows if r['orders_count'] > 0),
        'total_ar_balance': minor_to_str(tot_ar_minor),
        'customers_near_credit_limit_count': near_limit,
        'customers': rows,
    }


def build_supplier_performance(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    suppliers = list(Supplier.objects.filter(tenant=tenant))
    rows = []
    for sup in suppliers:
        pos = list(
            PurchaseOrder.objects.filter(tenant=tenant, supplier=sup, order_date__gte=date_from, order_date__lte=date_to)
            .exclude(status=PurchaseOrder.Status.CANCELLED)
        )
        grns = list(
            GoodsReceiptNote.objects.filter(tenant=tenant, supplier=sup, received_date__gte=date_from, received_date__lte=date_to)
            .select_related('purchase_order')
        )
        bills = list(
            PurchaseBill.objects.filter(tenant=tenant, supplier=sup, supplier_invoice_date__gte=date_from, supplier_invoice_date__lte=date_to)
            .exclude(status__in=[PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED])
        )
        on_time = sum(1 for g in grns if g.received_date <= g.purchase_order.expected_delivery_date)
        acc = sum(g.total_accepted_quantity for g in grns)
        rej = sum(g.total_rejected_quantity for g in grns)
        ord_qty = sum(p.total_ordered_quantity for p in pos)
        rec_qty = sum(p.total_received_quantity for p in pos)
        bill_minor = sum(to_minor(b.grand_total) for b in bills)

        rows.append(
            {
                'supplier_id': str(sup.id),
                'supplier_code': sup.code,
                'supplier_name': sup.name,
                'po_count': len(pos),
                'grn_count': len(grns),
                'on_time_grn_count': on_time,
                'on_time_rate_percent': _pct(on_time, len(grns)),
                'accepted_qty': float(acc),
                'rejected_qty': float(rej),
                'quality_accept_rate_percent': _pct(acc, acc + rej),
                'fill_rate_percent': _pct(rec_qty, ord_qty),
                'billed_spend': minor_to_str(bill_minor),
                'outstanding_payable': minor_to_str(to_minor(sup.outstanding_balance)),
            }
        )

    return {
        'methodology': {
            'formula_note': 'On-Time GRN Rate = GRNs received on/before linked PO expectedDeliveryDate ÷ Total GRNs; Quality Accept Rate = Accepted ÷ (Accepted + Rejected); Fill Rate = Received ÷ Ordered.',
            'date_basis': f'orderDate / receivedDate / supplierInvoiceDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['non-cancelled POs', 'posted GRNs', 'recorded/paid bills'],
            'excluded_statuses': ['cancelled POs and draft/cancelled bills'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
        },
        'suppliers': rows,
    }


def build_financial_and_profitability(tenant: Tenant, date_from: date, date_to: date) -> tuple[dict, dict]:
    currency, tz_name = _tenant_meta(tenant)
    stmts = build_financial_statements(tenant, date_from=date_from, date_to=date_to)
    fin_dash = build_finance_dashboard(tenant)

    pnl = stmts['profit_and_loss']
    bs = stmts['balance_sheet']
    cf = stmts['cash_flow_statement']

    rev_minor = pnl['total_revenue_minor']
    gross_minor = pnl['gross_profit_minor']
    net_minor = pnl['net_profit_minor']
    tot_assets = bs['total_assets_minor']
    tot_liab = bs['total_liabilities_minor']
    curr_ratio = round(tot_assets / tot_liab, 2) if tot_liab > 0 else 0.0

    financial = {
        'methodology': {
            'formula_note': '100% derived from Phase 4 GL P&L, Balance Sheet, and Indirect Cash Flow entries.',
            'date_basis': f'GL journal entryDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['posted journals', 'reversed journals + their balancing reversals'],
            'excluded_statuses': ['draft journals'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
        },
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'revenue_gl': pnl['total_revenue'],
        'cogs_gl': pnl['total_cogs'],
        'gross_profit_gl': pnl['gross_profit'],
        'operating_expenses_gl': pnl['total_operating_expense'],
        'net_profit_gl': pnl['net_profit'],
        'gross_margin_percent': _pct(gross_minor, rev_minor),
        'net_margin_percent': _pct(net_minor, rev_minor),
        'cash_balance': fin_dash['cash_and_bank_balance'],
        'ar_balance': fin_dash['accounts_receivable'],
        'ap_balance': fin_dash['accounts_payable'],
        'inventory_asset_balance': fin_dash['inventory_valuation'],
        'current_ratio_estimate': curr_ratio,
        'net_cash_change_period': cf['net_cash_change'],
        'expense_breakdown': [
            {'account_code': l['account_code'], 'account_name': l['account_name'], 'amount': l['amount']}
            for l in pnl['operating_expense_lines']
        ],
    }

    wac_map = _wac_map_for_tenant(tenant)
    invs = list(
        SalesInvoice.objects.filter(tenant=tenant, invoice_date__gte=date_from, invoice_date__lte=date_to)
        .exclude(status__in=[SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED])
        .prefetch_related('items__product__category')
    )
    cns = list(
        CreditNote.objects.filter(tenant=tenant, issue_date__gte=date_from, issue_date__lte=date_to)
        .exclude(status=CreditNote.Status.DRAFT)
    )

    stats: dict[str, dict] = {}
    for inv in invs:
        for it in inv.items.all():
            pid = str(it.product_id)
            unit_wac = wac_map.get((it.product_id, it.variant_id), wac_map.get((it.product_id, None), to_minor(it.product.purchase_price)))
            cur = stats.setdefault(
                pid,
                {
                    'product_id': pid,
                    'sku': it.sku,
                    'product_name': it.product_name,
                    'category_name': it.product.category.name if it.product and it.product.category else 'General',
                    'qty': Decimal('0.000'),
                    'net_rev_minor': 0,
                    'wac_unit_minor': unit_wac,
                    'cost_minor': 0,
                },
            )
            cur['qty'] += it.quantity
            cur['net_rev_minor'] += to_minor(it.taxable_value)
            cur['cost_minor'] += int((it.quantity * Decimal(unit_wac)).to_integral_value())

    for cn in cns:
        for line in cn.items or []:
            pid = str(line.get('productId') or '')
            if pid in stats:
                qty = Decimal(str(line.get('quantity') or 0))
                up_minor = to_minor(line.get('unitPrice') or 0)
                cur = stats[pid]
                cur['qty'] = max(Decimal('0.000'), cur['qty'] - qty)
                cur['net_rev_minor'] -= int((qty * Decimal(up_minor)).to_integral_value())
                cur['cost_minor'] = max(0, cur['cost_minor'] - int((qty * Decimal(cur['wac_unit_minor'])).to_integral_value()))

    tot_net = 0
    tot_cost = 0
    prod_rows = []
    for p in sorted(stats.values(), key=lambda x: -x['net_rev_minor']):
        tot_net += p['net_rev_minor']
        tot_cost += p['cost_minor']
        marg = p['net_rev_minor'] - p['cost_minor']
        prod_rows.append(
            {
                'product_id': p['product_id'],
                'sku': p['sku'],
                'product_name': p['product_name'],
                'category_name': p['category_name'],
                'invoiced_qty': float(p['qty']),
                'net_invoiced_revenue': minor_to_str(p['net_rev_minor']),
                'unit_wac_cost': minor_to_str(p['wac_unit_minor']),
                'total_wac_cost': minor_to_str(p['cost_minor']),
                'gross_margin': minor_to_str(marg),
                'margin_percent': _pct(marg, p['net_rev_minor']),
            }
        )

    tot_marg = tot_net - tot_cost
    profitability = {
        'methodology': {
            'formula_note': 'Product Gross Margin = Issued Invoice Line Taxable Value (net of Credit Note item returns) − (Invoiced Quantity × Current Running WAC).',
            'date_basis': f'Issued invoiceDate / creditNote issueDate in [{date_from.isoformat()}, {date_to.isoformat()}]',
            'included_statuses': ['issued/partially_paid/paid/overdue/credited invoices', 'credit notes'],
            'excluded_statuses': ['draft/cancelled invoices', 'taxes'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
            'limitation_note': 'Uses current live InventoryCostLayer WAC rather than frozen per-invoice historical lot cost snapshots.',
        },
        'total_invoiced_net_value': minor_to_str(tot_net),
        'total_applicable_wac_cost': minor_to_str(tot_cost),
        'total_estimated_gross_margin': minor_to_str(tot_marg),
        'overall_margin_percent': _pct(tot_marg, tot_net),
        'products': prod_rows,
    }
    return financial, profitability


def evaluate_deterministic_insights(tenant: Tenant, date_from: date, date_to: date) -> list[dict]:
    currency, _ = _tenant_meta(tenant)
    now_iso = timezone.now().isoformat()
    insights: list[dict] = []

    inv = build_inventory_analytics(tenant)
    if inv['low_stock_sku_count'] > 0 or inv['out_of_stock_sku_count'] > 0:
        insights.append(
            {
                'id': f'ins-{tenant.id}-stock',
                'tenant_id': str(tenant.id),
                'category': 'inventory',
                'severity': 'high' if inv['out_of_stock_sku_count'] > 0 else 'medium',
                'title': f"{inv['out_of_stock_sku_count']} Out-of-Stock & {inv['low_stock_sku_count']} Low-Stock SKUs",
                'summary': 'Active tracked items are at or below configured warehouse reorder thresholds.',
                'recommendation': 'Review Reorder Recommendations and raise draft Purchase Requisitions.',
                'rule_basis': 'Inventory available <= product.reorderLevel across active tracked SKUs.',
                'supporting_metrics': [
                    {'label': 'Low Stock SKUs', 'value': str(inv['low_stock_sku_count'])},
                    {'label': 'Out of Stock', 'value': str(inv['out_of_stock_sku_count'])},
                    {'label': 'WAC Valuation', 'value': f"{currency} {inv['total_wac_valuation']}"},
                ],
                'drilldown_path': '/app/analytics/forecasting',
                'is_mock_rule_insight': False,
                'generated_at': now_iso,
            }
        )

    cust = build_customer_analytics(tenant, date_from, date_to)
    if cust['customers_near_credit_limit_count'] > 0:
        insights.append(
            {
                'id': f'ins-{tenant.id}-credit',
                'tenant_id': str(tenant.id),
                'category': 'receivables',
                'severity': 'high',
                'title': f"{cust['customers_near_credit_limit_count']} Customer(s) Above 80% Credit Limit",
                'summary': f"Total AR exposure is {currency} {cust['total_ar_balance']} with partners approaching configured limits.",
                'recommendation': 'Prioritize invoice collections before confirming new credit orders.',
                'rule_basis': 'Customer AR balance / creditLimit >= 80%.',
                'supporting_metrics': [
                    {'label': 'Total AR', 'value': f"{currency} {cust['total_ar_balance']}"},
                    {'label': 'High Utilization Partners', 'value': str(cust['customers_near_credit_limit_count'])},
                ],
                'drilldown_path': '/app/finance/subledgers',
                'is_mock_rule_insight': False,
                'generated_at': now_iso,
            }
        )

    delayed_pos = list(
        PurchaseOrder.objects.filter(
            tenant=tenant,
            status__in=[
                PurchaseOrder.Status.APPROVED,
                PurchaseOrder.Status.SENT_TO_SUPPLIER,
                PurchaseOrder.Status.CONFIRMED,
                PurchaseOrder.Status.PARTIALLY_RECEIVED,
            ],
            expected_delivery_date__lt=date_to,
        )
    )
    if delayed_pos:
        insights.append(
            {
                'id': f'ins-{tenant.id}-po-delay',
                'tenant_id': str(tenant.id),
                'category': 'supplier',
                'severity': 'medium',
                'title': f'{len(delayed_pos)} Open Purchase Order(s) Past Expected Date',
                'summary': 'Pending inbound supplier shipments may delay downstream customer fulfilment.',
                'recommendation': 'Follow up with suppliers in Purchasing or trigger Supplier Delayed alerts.',
                'rule_basis': f'Open non-received POs with expectedDeliveryDate < {date_to.isoformat()}.',
                'supporting_metrics': [{'label': 'Overdue POs', 'value': ', '.join(p.po_number for p in delayed_pos[:5])}],
                'drilldown_path': '/app/purchasing/orders',
                'is_mock_rule_insight': False,
                'generated_at': now_iso,
            }
        )

    failed_auto = AutomationExecution.objects.filter(
        tenant=tenant, status__in=[AutomationExecution.Status.RETRYING, AutomationExecution.Status.FAILED]
    ).count()
    if failed_auto > 0:
        insights.append(
            {
                'id': f'ins-{tenant.id}-auto',
                'tenant_id': str(tenant.id),
                'category': 'automation',
                'severity': 'high',
                'title': f'{failed_auto} Automation Execution(s) Pending Retry / Failed',
                'summary': 'Automated notifications or rules encountered failures awaiting retry or cancellation.',
                'recommendation': 'Inspect Automation Execution Queue to resolve failures and retry.',
                'rule_basis': 'AutomationExecution status in [retrying, failed].',
                'supporting_metrics': [{'label': 'Actionable Runs', 'value': str(failed_auto)}],
                'drilldown_path': '/app/automation/executions',
                'is_mock_rule_insight': False,
                'generated_at': now_iso,
            }
        )

    _, prof = build_financial_and_profitability(tenant, date_from, date_to)
    if prof['products']:
        insights.append(
            {
                'id': f'ins-{tenant.id}-margin',
                'tenant_id': str(tenant.id),
                'category': 'margin',
                'severity': 'info',
                'title': f"Estimated Gross Margin Across Invoiced Goods: {prof['overall_margin_percent']}%",
                'summary': f"Based on {currency} {prof['total_invoiced_net_value']} net invoiced revenue vs {currency} {prof['total_applicable_wac_cost']} applicable WAC cost.",
                'recommendation': 'Review product margins net of rebates and credit notes.',
                'rule_basis': '(Net Invoiced Taxable Value - Units * WAC) / Net Invoiced Taxable Value.',
                'supporting_metrics': [
                    {'label': 'Net Invoiced', 'value': f"{currency} {prof['total_invoiced_net_value']}"},
                    {'label': 'Est. Margin', 'value': f"{currency} {prof['total_estimated_gross_margin']}"},
                ],
                'drilldown_path': '/app/analytics/operations',
                'is_mock_rule_insight': False,
                'generated_at': now_iso,
            }
        )
    return insights


def build_executive_analytics(tenant: Tenant, date_from: date, date_to: date) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    stmts = build_financial_statements(tenant, date_from=date_from, date_to=date_to)
    fin_dash = build_finance_dashboard(tenant)
    pnl = stmts['profit_and_loss']

    rev_m = pnl['total_revenue_minor']
    gross_m = pnl['gross_profit_minor']
    net_m = pnl['net_profit_minor']

    booked_sales_m = sum(
        to_minor(o.grand_total)
        for o in SalesOrder.objects.filter(
            tenant=tenant, is_replacement_order=False, order_date__gte=date_from, order_date__lte=date_to
        ).exclude(status=SalesOrder.Status.CANCELLED)
    )
    booked_purch_m = sum(
        to_minor(p.grand_total)
        for p in PurchaseOrder.objects.filter(
            tenant=tenant, order_date__gte=date_from, order_date__lte=date_to
        ).exclude(status=PurchaseOrder.Status.CANCELLED)
    )
    delivs = DeliveryTask.objects.filter(
        tenant=tenant, scheduled_date__gte=date_from, scheduled_date__lte=date_to
    ).exclude(status=DeliveryTask.Status.CANCELLED)
    deliv_tot = delivs.count()
    deliv_done = delivs.filter(status=DeliveryTask.Status.DELIVERED).count()

    execs = AutomationExecution.objects.filter(
        tenant=tenant, created_at__date__gte=date_from, created_at__date__lte=date_to
    ).exclude(status=AutomationExecution.Status.CANCELLED)
    ex_tot = execs.count()
    ex_ok = execs.filter(status=AutomationExecution.Status.SUCCEEDED).count()

    return {
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'currency': currency,
        'timezone': tz_name,
        'methodology': {
            'formula_note': 'Revenue, Gross Profit, Net Profit, Cash, AR, AP, and Inventory Asset derive directly from posted Phase 4 General Ledger entries. Sales & Purchase bookings exclude cancelled and replacement orders.',
            'date_basis': f'Document / GL entry date between {date_from.isoformat()} and {date_to.isoformat()}',
            'included_statuses': ['posted journals', 'non-cancelled orders', 'non-cancelled deliveries'],
            'excluded_statuses': ['draft journals', 'cancelled orders/invoices/deliveries', 'replacement_order'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
            'limitation_note': 'Dates filter stored tenant business dates.',
        },
        'kpis': {
            'gl_recognized_revenue': pnl['total_revenue'],
            'gl_gross_profit': pnl['gross_profit'],
            'gl_net_profit': pnl['net_profit'],
            'gl_gross_margin_percent': _pct(gross_m, rev_m),
            'gl_net_margin_percent': _pct(net_m, rev_m),
            'cash_and_bank_balance': fin_dash['cash_and_bank_balance'],
            'accounts_receivable_control': fin_dash['accounts_receivable'],
            'accounts_payable_control': fin_dash['accounts_payable'],
            'inventory_valuation_wac': fin_dash['inventory_valuation'],
            'booked_sales_order_value': minor_to_str(booked_sales_m),
            'booked_purchase_order_value': minor_to_str(booked_purch_m),
            'delivery_on_time_completion_percent': _pct(deliv_done, deliv_tot),
            'total_deliveries_evaluated': deliv_tot,
            'automation_success_rate_percent': _pct(ex_ok, ex_tot),
        },
        'top_insights': evaluate_deterministic_insights(tenant, date_from, date_to)[:4],
    }


def build_operations_bundle(tenant: Tenant, date_from: date, date_to: date) -> dict:
    fin, prof = build_financial_and_profitability(tenant, date_from, date_to)
    return {
        'sales': build_sales_analytics(tenant, date_from, date_to),
        'purchasing': build_purchasing_analytics(tenant, date_from, date_to),
        'inventory': build_inventory_analytics(tenant),
        'warehouse_performance': build_warehouse_performance(tenant, date_from, date_to),
        'customers': build_customer_analytics(tenant, date_from, date_to),
        'suppliers': build_supplier_performance(tenant, date_from, date_to),
        'financial': fin,
        'profitability': prof,
    }


def build_demand_forecast(
    tenant: Tenant,
    *,
    as_of_date: date,
    lookback_days: int = 22,
    target_cover_days: int = 21,
) -> dict:
    currency, tz_name = _tenant_meta(tenant)
    lookback = max(7, min(90, int(lookback_days)))
    cover = max(7, min(90, int(target_cover_days)))
    lookback_start = as_of_date - timedelta(days=lookback - 1)

    orders = list(
        SalesOrder.objects.filter(
            tenant=tenant,
            is_replacement_order=False,
            order_date__gte=lookback_start,
            order_date__lte=as_of_date,
        )
        .exclude(status__in=[SalesOrder.Status.DRAFT, SalesOrder.Status.CANCELLED])
        .prefetch_related('items')
    )
    active_history_days = len({o.order_date for o in orders})
    outward_map: dict[tuple, float] = {}
    for o in orders:
        for it in o.items.all():
            k = (it.product_id, o.warehouse_id)
            outward_map[k] = outward_map.get(k, 0.0) + float(it.quantity)

    incoming_map: dict[tuple, float] = {}
    for po in PurchaseOrder.objects.filter(
        tenant=tenant,
        status__in=[
            PurchaseOrder.Status.APPROVED,
            PurchaseOrder.Status.SENT_TO_SUPPLIER,
            PurchaseOrder.Status.CONFIRMED,
            PurchaseOrder.Status.PARTIALLY_RECEIVED,
        ],
    ).prefetch_related('items'):
        for it in po.items.all():
            pend = max(0.0, float(it.ordered_quantity - it.received_quantity))
            if pend > 0:
                k = (it.product_id, po.destination_warehouse_id)
                incoming_map[k] = incoming_map.get(k, 0.0) + pend

    stock_agg: dict[tuple, dict] = {}
    for st in InventoryStock.objects.filter(tenant=tenant, product__track_inventory=True).select_related(
        'product__primary_unit', 'product__preferred_supplier', 'warehouse'
    ):
        k = (st.product_id, st.warehouse_id)
        cur = stock_agg.setdefault(
            k, {'product': st.product, 'warehouse': st.warehouse, 'avail': 0.0, 'res': 0.0}
        )
        cur['avail'] += float(st.available_quantity)
        cur['res'] += float(st.reserved_quantity)

    span = max(1, (as_of_date - lookback_start).days + 1)
    rows = []
    for k, s in stock_agg.items():
        prod = s['product']
        wh = s['warehouse']
        obs = outward_map.get(k, 0.0)
        avg_daily = round(obs / span, 2)
        incoming = incoming_map.get(k, 0.0)
        days_cov = round(s['avail'] / avg_daily, 1) if avg_daily > 0 else None

        rec_qty = 0
        if avg_daily > 0:
            req = cover * avg_daily + float(prod.min_stock_level)
            rec_qty = max(0, int(math.ceil(req - s['avail'] - incoming)))
        elif prod.reorder_level > 0 and s['avail'] <= prod.reorder_level:
            rec_qty = max(0, int(math.ceil(prod.reorder_level * 2 - s['avail'] - incoming)))

        if s['avail'] <= 0 or (days_cov is not None and days_cov <= 5):
            urg = 'critical'
        elif rec_qty > 0 or (prod.reorder_level > 0 and s['avail'] <= prod.reorder_level) or (days_cov is not None and days_cov <= 14):
            urg = 'reorder_now'
        elif obs == 0:
            urg = 'no_movement'
        else:
            urg = 'adequate'

        if obs == 0:
            conf = 'insufficient_history'
        elif active_history_days >= 10 and lookback >= 30:
            conf = 'moderate'
        else:
            conf = 'low_limited_history'

        rows.append(
            {
                'product_id': str(prod.id),
                'sku': prod.sku,
                'product_name': prod.name,
                'warehouse_id': str(wh.id),
                'warehouse_name': wh.name,
                'unit_name': prod.primary_unit.short_name if prod.primary_unit else 'Unit',
                'observed_outward_units': obs,
                'active_history_days': active_history_days,
                'avg_daily_demand': avg_daily,
                'available_stock': s['avail'],
                'reserved_stock': s['res'],
                'incoming_on_order_qty': incoming,
                'reorder_level': float(prod.reorder_level),
                'min_stock_level': float(prod.min_stock_level),
                'days_of_cover': days_cov,
                'recommended_order_qty': rec_qty,
                'urgency': urg,
                'confidence_level': conf,
                'preferred_supplier_id': str(prod.preferred_supplier_id) if prod.preferred_supplier_id else None,
                'preferred_supplier_name': prod.preferred_supplier.name if prod.preferred_supplier else None,
            }
        )

    rank = {'critical': 0, 'reorder_now': 1, 'adequate': 2, 'no_movement': 3}
    rows.sort(key=lambda r: (rank[r['urgency']], -r['recommended_order_qty']))

    return {
        'methodology': {
            'formula_note': 'Deterministic Run-Rate Estimate: avgDailyDemand = observedOutwardUnits / lookbackDays; daysOfCover = availableStock / avgDailyDemand; recommendedOrderQty = max(0, ceil(targetCoverDays * avgDailyDemand + minStockLevel - availableStock - incomingOnOrderQty)).',
            'date_basis': f'Confirmed/fulfilled non-cancelled Sales Orders in [{lookback_start.isoformat()}, {as_of_date.isoformat()}]',
            'included_statuses': ['confirmed', 'picking', 'packing', 'dispatched', 'delivered'],
            'excluded_statuses': ['draft orders', 'cancelled orders', 'replacement orders'],
            'currency': currency,
            'timezone': tz_name,
            'calculated_by': 'django_orm_and_gl_engine',
            'limitation_note': 'Deterministic run-rate estimate only (NOT ML/ARIMA forecasting). Short active history (<30 days) reduces confidence ratings.',
        },
        'lookback_start': lookback_start.isoformat(),
        'as_of_date': as_of_date.isoformat(),
        'lookback_days': lookback,
        'target_cover_days': cover,
        'rows': rows,
    }


def get_dataset_spec(dataset_id: str) -> dict | None:
    return next((d for d in CUSTOM_REPORT_DATASETS if d['id'] == dataset_id), None)


def run_allowlisted_report(
    *,
    tenant: Tenant,
    tenant_permissions: set[str],
    is_owner: bool,
    dataset: str,
    columns: list[str],
    date_from: str = '',
    date_to: str = '',
    status_filter: str = '',
    search: str = '',
) -> dict:
    spec = get_dataset_spec(dataset)
    if spec is None:
        raise AppBaseException(f'Unsupported dataset "{dataset}".', code='INVALID_REPORT_DATASET', status_code=400)

    req_perm = spec['required_permission']
    if not is_owner and req_perm not in tenant_permissions:
        raise AppBaseException(
            f'Requires permission "{req_perm}" to query {spec["label"]}.',
            code='DATASET_PERMISSION_DENIED',
            status_code=403,
        )

    allowed_keys = {f['key'] for f in spec['fields']}
    req_cols = columns if columns else list(spec['default_columns'])
    for col in req_cols:
        if col not in allowed_keys:
            raise AppBaseException(
                f'Field "{col}" is not in the allowlisted catalog for {spec["label"]}.',
                code='INVALID_REPORT_FIELD',
                status_code=400,
            )

    currency, tz_name = _tenant_meta(tenant)
    sel_fields = [next(f for f in spec['fields'] if f['key'] == k) for k in req_cols]
    st_f = status_filter.strip() if status_filter and status_filter != 'all' else ''
    s_q = search.strip().lower()

    d_from = date.fromisoformat(date_from[:10]) if date_from else None
    d_to = date.fromisoformat(date_to[:10]) if date_to else None

    raw_rows: list[dict] = []
    if dataset == 'sales_orders':
        qs = SalesOrder.objects.filter(tenant=tenant).select_related('customer', 'warehouse')
        if d_from:
            qs = qs.filter(order_date__gte=d_from)
        if d_to:
            qs = qs.filter(order_date__lte=d_to)
        if st_f:
            qs = qs.filter(status=st_f)
        for o in qs:
            raw_rows.append({
                'orderNumber': o.order_number,
                'orderDate': o.order_date.isoformat(),
                'customerName': o.customer.name,
                'warehouseName': o.warehouse.name,
                'totalQuantity': float(o.total_quantity),
                'dispatchedQuantity': float(o.dispatched_quantity),
                'status': o.status,
                'paymentStatus': o.payment_status,
                'grandTotal': minor_to_str(to_minor(o.grand_total)),
            })
    elif dataset == 'sales_invoices':
        qs = SalesInvoice.objects.filter(tenant=tenant).select_related('sales_order', 'customer')
        if d_from:
            qs = qs.filter(invoice_date__gte=d_from)
        if d_to:
            qs = qs.filter(invoice_date__lte=d_to)
        if st_f:
            qs = qs.filter(status=st_f)
        for i in qs:
            raw_rows.append({
                'invoiceNumber': i.invoice_number,
                'orderNumber': i.sales_order.order_number,
                'invoiceDate': i.invoice_date.isoformat(),
                'dueDate': i.due_date.isoformat(),
                'customerName': i.customer.name,
                'taxableValue': minor_to_str(to_minor(i.taxable_value)),
                'grandTotal': minor_to_str(to_minor(i.grand_total)),
                'paidAmount': minor_to_str(to_minor(i.paid_amount)),
                'outstandingAmount': minor_to_str(to_minor(i.outstanding_amount)),
                'status': i.status,
            })
    elif dataset == 'purchase_orders':
        qs = PurchaseOrder.objects.filter(tenant=tenant).select_related('supplier', 'destination_warehouse')
        if d_from:
            qs = qs.filter(order_date__gte=d_from)
        if d_to:
            qs = qs.filter(order_date__lte=d_to)
        if st_f:
            qs = qs.filter(status=st_f)
        for p in qs:
            raw_rows.append({
                'poNumber': p.po_number,
                'orderDate': p.order_date.isoformat(),
                'expectedDeliveryDate': p.expected_delivery_date.isoformat(),
                'supplierName': p.supplier.name,
                'destinationWarehouseName': p.destination_warehouse.name,
                'totalOrderedQuantity': float(p.total_ordered_quantity),
                'totalReceivedQuantity': float(p.total_received_quantity),
                'grandTotal': minor_to_str(to_minor(p.grand_total)),
                'status': p.status,
            })
    elif dataset == 'inventory_stock':
        wac_map = _wac_map_for_tenant(tenant)
        for st in InventoryStock.objects.filter(tenant=tenant).select_related('product', 'warehouse'):
            wac = wac_map.get((st.product_id, st.variant_id), wac_map.get((st.product_id, None), to_minor(st.product.purchase_price)))
            sell_val = int(((st.available_quantity + st.reserved_quantity) * Decimal(wac)).to_integral_value())
            raw_rows.append({
                'sku': st.product.sku,
                'productName': st.product.name,
                'warehouseName': st.warehouse.name,
                'availableQuantity': float(st.available_quantity),
                'reservedQuantity': float(st.reserved_quantity),
                'damagedQuantity': float(st.damaged_quantity),
                'unitWacCost': minor_to_str(wac),
                'stockValue': minor_to_str(sell_val),
            })
    elif dataset == 'deliveries':
        qs = DeliveryTask.objects.filter(tenant=tenant).select_related('dispatch', 'sales_order', 'customer')
        if d_from:
            qs = qs.filter(scheduled_date__gte=d_from)
        if d_to:
            qs = qs.filter(scheduled_date__lte=d_to)
        if st_f:
            qs = qs.filter(status=st_f)
        for d in qs:
            raw_rows.append({
                'deliveryNumber': d.delivery_number,
                'shipmentNumber': d.dispatch.shipment_number,
                'orderNumber': d.sales_order.order_number,
                'customerName': d.customer.name,
                'assignedEmployeeName': d.assigned_employee_name or 'Unassigned',
                'scheduledDate': d.scheduled_date.isoformat(),
                'attemptCount': d.attempt_count,
                'status': d.status,
            })
    elif dataset == 'general_ledger':
        qs = JournalEntry.objects.filter(
            tenant=tenant, status__in=[JournalEntry.Status.POSTED, JournalEntry.Status.REVERSED]
        ).select_related('period')
        if d_from:
            qs = qs.filter(entry_date__gte=d_from)
        if d_to:
            qs = qs.filter(entry_date__lte=d_to)
        if st_f:
            qs = qs.filter(status=st_f)
        for j in qs:
            raw_rows.append({
                'journalNumber': j.journal_number,
                'entryDate': j.entry_date.isoformat(),
                'periodName': j.period.name,
                'sourceEventType': j.source_event_type,
                'sourceDocumentNumber': j.source_document_number or '',
                'memo': j.memo,
                'totalDebit': minor_to_str(j.total_debit_minor),
                'status': j.status,
            })

    if s_q:
        raw_rows = [
            row for row in raw_rows
            if any(s_q in str(val or '').lower() for val in row.values())
        ]

    total_matched = len(raw_rows)
    truncated = total_matched > MAX_CUSTOM_REPORT_ROWS
    bounded = [{k: row.get(k) for k in req_cols} for row in raw_rows[:MAX_CUSTOM_REPORT_ROWS]]

    return {
        'dataset': spec['id'],
        'dataset_label': spec['label'],
        'timezone': tz_name,
        'currency': currency,
        'columns': sel_fields,
        'rows': bounded,
        'total_matched_rows': total_matched,
        'truncated_to_limit': truncated,
        'generated_at': timezone.now().isoformat(),
    }


@transaction.atomic
def export_report_to_storage(
    *,
    tenant: Tenant,
    user,
    tenant_permissions: set[str],
    is_owner: bool,
    dataset: str,
    columns: list[str],
    file_format: str = 'csv',
    date_from: str = '',
    date_to: str = '',
    status_filter: str = '',
    search: str = '',
    actor_label: str = '',
) -> dict:
    report = run_allowlisted_report(
        tenant=tenant,
        tenant_permissions=tenant_permissions,
        is_owner=is_owner,
        dataset=dataset,
        columns=columns,
        date_from=date_from,
        date_to=date_to,
        status_filter=status_filter,
        search=search,
    )
    fmt = 'json' if file_format == 'json' else 'csv'
    headers = [c['label'] for c in report['columns']]
    keys = [c['key'] for c in report['columns']]
    rows = [[row.get(k, '') for k in keys] for row in report['rows']]

    if fmt == 'json':
        content_text = json.dumps(report['rows'], indent=2)
        mime = 'application/json'
    else:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        for r in rows:
            writer.writerow(['' if v is None else v for v in r])
        content_text = buf.getvalue()
        mime = 'text/csv'

    export_num = next_document_number(tenant, 'EXA')
    filename = f'{report["dataset"]}-{timezone.localdate().isoformat()}.{fmt}'
    uploaded = SimpleUploadedFile(filename, content_text.encode('utf-8'), content_type=mime)

    export_obj = CustomReportExport.objects.create(
        tenant=tenant,
        export_number=export_num,
        requested_by_user=user,
        requested_by_name=actor_label or (user.full_name or user.email),
        dataset=report['dataset'],
        file_format=fmt,
        filters_summary=f'Date: {date_from or "All"}..{date_to or "All"} • Status: {status_filter or "all"}',
        selected_columns=keys,
        timezone_name=report['timezone'],
        row_count=len(rows),
        status=CustomReportExport.Status.COMPLETED,
        is_mock_export=False,
    )

    stored_file, download_url = upload_tenant_file_record(
        tenant=tenant,
        user=user,
        category='reports',
        file_obj=uploaded,
        associated_model='analytics.CustomReportExport',
        associated_object_id=str(export_obj.id),
    )
    export_obj.stored_file = stored_file
    export_obj.save(update_fields=['stored_file', 'updated_at'])

    return {
        'export_obj': export_obj,
        'download_url': download_url,
        'filename': filename,
        'mime_type': f'{mime};charset=utf-8;',
        'content_text': content_text,
        'headers': headers,
        'rows': rows,
    }
