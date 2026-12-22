from decimal import Decimal

from django.db import transaction
from django.db.models import F, Sum
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Product, ProductVariant
from apps.core.services import (
    check_or_store_idempotency,
    extract_idempotency_key,
    next_document_number,
)
from apps.customers.models import Customer
from apps.inventory.models import InventoryStock, StockMovement
from apps.inventory.services import (
    get_unit_wac_minor,
    issue_physical_stock,
    receive_stock,
    reserve_stock,
)
from apps.purchasing.models import GoodsReceiptNote, PurchaseBill, PurchaseOrder
from apps.sales.models import PickingItem, PickingList, SalesInvoice, SalesOrder, SalesOrderItem
from apps.suppliers.models import Supplier
from apps.tenancy.models import Tenant
from apps.warehouses.models import Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.gst import calculate_gst_document, round_money_dec

from .models import (
    CreditNote,
    DebitNote,
    PurchaseReturn,
    PurchaseReturnItem,
    ReplacementOrder,
    SalesReturn,
    SalesReturnItem,
)
from .serializers import (
    CreatePurchaseReturnSerializer,
    CreateSalesReturnSerializer,
    CreditNoteSerializer,
    DebitNoteSerializer,
    InspectSalesReturnSerializer,
    PurchaseReturnSerializer,
    ReplacementOrderSerializer,
    SalesReturnSerializer,
)


def _select_sr_qs(tenant):
    return (
        SalesReturn.objects.filter(tenant=tenant)
        .select_related('customer', 'sales_order', 'invoice', 'warehouse', 'credit_note', 'replacement_order')
        .prefetch_related('items__variant')
    )


def _select_pr_qs(tenant):
    return (
        PurchaseReturn.objects.filter(tenant=tenant)
        .select_related('supplier', 'purchase_order', 'grn', 'purchase_bill', 'warehouse', 'debit_note')
        .prefetch_related('items__variant')
    )


class SalesReturnListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('returns.view',), 'POST': ('returns.create',)}
    pagination_class = None

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_sales_list', responses={200: SalesReturnSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(SalesReturnSerializer(_select_sr_qs(request.tenant), many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_sales_create', request=CreateSalesReturnSerializer, responses={201: SalesReturnSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateSalesReturnSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            so = SalesOrder.objects.select_for_update().filter(id=data['sales_order_id'], tenant=request.tenant).select_related('customer').first()
            wh = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
            if so is None or wh is None:
                raise AppBaseException('Valid sales order and warehouse are required.', code='INVALID_REFERENCE', status_code=404)
            inv = SalesInvoice.objects.filter(id=data['invoice_id'], sales_order=so).first() if data.get('invoice_id') else None

            sr = SalesReturn.objects.create(
                tenant=request.tenant,
                return_number=next_document_number(request.tenant, 'SR', data['return_date']),
                customer=so.customer,
                sales_order=so,
                invoice=inv,
                warehouse=wh,
                return_date=data['return_date'],
                reason=data['reason'],
                status=SalesReturn.Status.PENDING_APPROVAL if data.get('submit_for_approval', True) else SalesReturn.Status.DRAFT,
                notes=data.get('notes', '').strip(),
                created_by_name=request.user.full_name or request.user.email,
            )
            total_val = Decimal('0.00')
            for row in data['items']:
                prod = Product.objects.filter(id=row['product_id'], tenant=request.tenant).select_related('primary_unit').first()
                if prod is None:
                    raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
                var = ProductVariant.objects.filter(id=row['variant_id'], product=prod).first() if row.get('variant_id') else None
                so_item = SalesOrderItem.objects.filter(id=row['sales_order_item_id'], sales_order=so).first() if row.get('sales_order_item_id') else None

                # Validate against dispatched quantity minus prior returns
                prior_ret = (
                    SalesReturnItem.objects.filter(
                        sales_return__sales_order=so,
                        product=prod,
                        variant=var,
                    )
                    .exclude(sales_return__status__in=(SalesReturn.Status.CANCELLED, SalesReturn.Status.REJECTED))
                    .exclude(sales_return_id=sr.id)
                    .aggregate(s=Sum('returned_quantity'))['s']
                    or Decimal('0.000')
                )
                dispatched_cap = so_item.dispatched_quantity if so_item else so.dispatched_quantity
                if row['returned_quantity'] > max(Decimal('0.000'), dispatched_cap - prior_ret):
                    raise AppBaseException(
                        f'{prod.sku}: return quantity ({row["returned_quantity"]}) exceeds returnable dispatched balance.',
                        code='OVER_RETURN_DISALLOWED',
                        status_code=400,
                    )

                gross_line = round_money_dec(row['returned_quantity'] * row['unit_price'])
                gst_amt = round_money_dec(gross_line * Decimal(row['gst_rate']) / Decimal('100'))
                line_total = round_money_dec(gross_line + gst_amt)
                total_val += line_total
                SalesReturnItem.objects.create(
                    sales_return=sr, sales_order_item=so_item, product=prod, variant=var,
                    product_name=prod.name, sku=var.sku if var else prod.sku,
                    unit_name=prod.primary_unit.name, returned_quantity=row['returned_quantity'],
                    unit_price=row['unit_price'], gst_rate=row['gst_rate'], line_total=line_total,
                )
            sr.total_return_value = total_val
            sr.save(update_fields=['total_return_value', 'updated_at'])
            return status.HTTP_201_CREATED, SalesReturnSerializer(_select_sr_qs(request.tenant).get(id=sr.id)).data

        st_code, payload = check_or_store_idempotency(tenant_id=request.tenant.id, endpoint='sales_return_create', key=idem_key, fn=_execute)
        return Response(payload, status=st_code)


class SalesReturnActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        if action in ('approve', 'reject'):
            self.required_permissions = ('returns.approve',)
        elif action == 'inspect-process':
            self.required_permissions = ('returns.process',)
        elif action == 'create-replacement':
            self.required_permissions = ('returns.manage_replacements',)
        else:
            self.required_permissions = ('returns.create',)
        return super().get_permissions()

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_sales_action', request=OpenApiTypes.OBJECT, responses={200: SalesReturnSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, return_id: str, action: str) -> Response:
        sr = (
            SalesReturn.objects.select_for_update(of=('self',))
            .filter(id=return_id, tenant=request.tenant)
            .select_related('customer', 'sales_order', 'invoice', 'warehouse')
            .prefetch_related('items__product', 'items__variant', 'items__sales_order_item')
            .first()
        )
        if sr is None:
            raise AppBaseException('Sales return not found.', code='RETURN_NOT_FOUND', status_code=404)

        if action == 'submit':
            sr.status = SalesReturn.Status.PENDING_APPROVAL
            sr.save(update_fields=['status', 'updated_at'])
        elif action == 'approve':
            if sr.status not in (SalesReturn.Status.DRAFT, SalesReturn.Status.PENDING_APPROVAL, SalesReturn.Status.SUBMITTED):
                raise AppBaseException('Return cannot be approved in its current state.', code='INVALID_STATUS', status_code=400)
            sr.status = SalesReturn.Status.APPROVED
            sr.approved_by_name = request.user.full_name or request.user.email
            sr.save(update_fields=['status', 'approved_by_name', 'updated_at'])
        elif action == 'reject':
            sr.status = SalesReturn.Status.REJECTED
            sr.notes = str(request.data.get('reason') or sr.notes)
            sr.save(update_fields=['status', 'notes', 'updated_at'])
        elif action == 'inspect-process':
            if sr.stock_posted:
                return Response(SalesReturnSerializer(_select_sr_qs(request.tenant).get(id=sr.id)).data, status=status.HTTP_200_OK)
            if sr.status not in (SalesReturn.Status.APPROVED, SalesReturn.Status.UNDER_INSPECTION):
                raise AppBaseException('Sales return must be approved before inspection.', code='INVALID_STATUS', status_code=400)
            serializer = InspectSalesReturnSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data

            items_map = {it.id: it for it in sr.items.all()}
            credit_items = []
            restock_cost_minor = 0
            damaged_cost_minor = 0
            for row in data['items']:
                it = items_map.get(row['item_id'])
                if it is None:
                    raise AppBaseException('Sales return line item not found.', code='ITEM_NOT_FOUND', status_code=404)
                it.inspection_condition = row['inspection_condition']
                it.disposition = row['disposition']
                it.inspection_notes = row.get('inspection_notes', '').strip()
                it.save(update_fields=['inspection_condition', 'disposition', 'inspection_notes', 'updated_at'])

                if row['disposition'] == 'restock' and it.product.track_inventory:
                    wac_minor = get_unit_wac_minor(request.tenant, it.product, it.variant)
                    _, mov = receive_stock(
                        tenant=request.tenant,
                        product=it.product,
                        warehouse=sr.warehouse,
                        quantity=it.returned_quantity,
                        unit_cost_minor=wac_minor,
                        reference_number=sr.return_number,
                        movement_type=StockMovement.MovementType.RETURN,
                        variant=it.variant,
                        performed_by=request.user,
                        performed_by_name=request.user.full_name or request.user.email,
                        notes=f'Customer return restocked ({sr.return_number})',
                    )
                    restock_cost_minor += mov.total_cost_minor
                elif row['disposition'] == 'damaged_inventory' and it.product.track_inventory:
                    stk, _ = InventoryStock.objects.select_for_update().get_or_create(
                        tenant=request.tenant, product=it.product, variant=it.variant, warehouse=sr.warehouse
                    )
                    stk.damaged_quantity += it.returned_quantity
                    stk.save(update_fields=['damaged_quantity', 'updated_at'])
                    dmg_wac = get_unit_wac_minor(request.tenant, it.product, it.variant)
                    dmg_cost_minor = int((Decimal(str(it.returned_quantity)) * Decimal(dmg_wac)).to_integral_value())
                    damaged_cost_minor += dmg_cost_minor
                    StockMovement.objects.create(
                        tenant=request.tenant,
                        reference_number=sr.return_number,
                        product=it.product,
                        variant=it.variant,
                        warehouse=sr.warehouse,
                        movement_type=StockMovement.MovementType.DAMAGE,
                        quantity_delta=Decimal('0.000'),
                        quantity_after=stk.available_quantity + stk.reserved_quantity + stk.damaged_quantity,
                        unit_cost_minor=dmg_wac,
                        total_cost_minor=dmg_cost_minor,
                        performed_by=request.user,
                        performed_by_name=request.user.full_name or request.user.email,
                        notes=f'Damaged customer return logged ({sr.return_number})',
                    )

                if row['disposition'] != 'reject_return' and row['disposition'] != 'replacement':
                    credit_items.append(it)

            sr.stock_posted = True
            sr.stock_posted_at = timezone.now()
            sr.inspected_by_name = request.user.full_name or request.user.email
            sr.inspected_at = timezone.now()
            sr.status = SalesReturn.Status.COMPLETED
            sr.save()

            from apps.finance.posting import post_credit_note_journal, post_sales_return_inventory_journal
            actor_name = request.user.full_name or request.user.email
            if restock_cost_minor > 0:
                post_sales_return_inventory_journal(sr, restock_cost_minor, restocked=True, actor_name=actor_name)
            if damaged_cost_minor > 0:
                post_sales_return_inventory_journal(sr, damaged_cost_minor, restocked=False, actor_name=actor_name)

            if data.get('create_credit_note', True) and credit_items:
                place_state = (sr.sales_order.shipping_address or sr.sales_order.billing_address or {}).get('state', '') or request.tenant.state
                summary = calculate_gst_document(
                    source_state=sr.warehouse.state or request.tenant.state,
                    place_of_supply_state=place_state,
                    pricing_mode='exclusive',
                    lines=[{'quantity': it.returned_quantity, 'unit_price': it.unit_price, 'discount_percent': 0, 'gst_rate': it.gst_rate} for it in credit_items],
                )
                if request.tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
                    summary = calculate_gst_document(
                        source_state=sr.warehouse.state or request.tenant.state,
                        place_of_supply_state=place_state,
                        pricing_mode='exclusive',
                        lines=[{'quantity': it.returned_quantity, 'unit_price': it.unit_price, 'discount_percent': 0, 'gst_rate': 0} for it in credit_items],
                    )
                note_lines = [
                    {
                        'productId': str(it.product_id),
                        'productName': it.product_name,
                        'sku': it.sku,
                        'quantity': float(it.returned_quantity),
                        'unitPrice': float(it.unit_price),
                        'gstRate': it.gst_rate,
                        'taxAmount': float(summary.lines[idx].cgst_amount + summary.lines[idx].sgst_amount + summary.lines[idx].igst_amount),
                        'lineTotal': float(summary.lines[idx].line_total),
                    }
                    for idx, it in enumerate(credit_items)
                ]
                applied = Decimal('0.00')
                unapplied = summary.grand_total
                if sr.invoice and sr.invoice.status not in (SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED):
                    inv = SalesInvoice.objects.select_for_update().get(id=sr.invoice_id)
                    applied = min(inv.outstanding_amount, summary.grand_total)
                    unapplied = summary.grand_total - applied
                    inv.credited_amount += applied
                    inv.outstanding_amount -= applied
                    if inv.outstanding_amount == Decimal('0.00'):
                        inv.status = SalesInvoice.Status.CREDITED
                    inv.save(update_fields=['credited_amount', 'outstanding_amount', 'status', 'updated_at'])

                cn = CreditNote.objects.create(
                    tenant=request.tenant,
                    credit_note_number=next_document_number(request.tenant, 'CN'),
                    customer=sr.customer,
                    invoice=sr.invoice,
                    sales_return=sr,
                    reason=sr.reason,
                    items=note_lines,
                    taxable_value=summary.taxable_value,
                    cgst_total=summary.cgst_total,
                    sgst_total=summary.sgst_total,
                    igst_total=summary.igst_total,
                    round_off=summary.round_off,
                    grand_total=summary.grand_total,
                    applied_amount=applied,
                    unapplied_amount=unapplied,
                    status=CreditNote.Status.APPLIED if unapplied == Decimal('0.00') else CreditNote.Status.ISSUED,
                    created_by_name=request.user.full_name or request.user.email,
                )
                Customer.objects.filter(id=sr.customer_id).update(outstanding_balance=F('outstanding_balance') - summary.grand_total)
                post_credit_note_journal(cn, actor_name)

        elif action == 'create-replacement':
            if hasattr(sr, 'replacement_order') and sr.replacement_order:
                return Response(ReplacementOrderSerializer(sr.replacement_order).data, status=status.HTTP_200_OK)
            rep_so = SalesOrder.objects.create(
                tenant=request.tenant,
                order_number=next_document_number(request.tenant, 'REP-SO'),
                customer=sr.customer,
                pricing_level=sr.customer.default_price_level,
                billing_address=sr.sales_order.billing_address,
                shipping_address=sr.sales_order.shipping_address,
                warehouse=sr.warehouse,
                order_date=timezone.localdate(),
                sales_executive=request.membership,
                sales_executive_name=request.user.full_name or request.user.email,
                payment_terms='Immediate',
                total_quantity=sum((i.returned_quantity for i in sr.items.all()), Decimal('0.000')),
                status=SalesOrder.Status.CONFIRMED,
                fulfilment_status=SalesOrder.FulfilmentStatus.RESERVED,
                stock_reserved=True,
                is_replacement_order=True,
                source_return_id=sr.id,
                notes=f'Zero-dollar warranty replacement for {sr.return_number}',
                created_by_name=request.user.full_name or request.user.email,
            )
            rep_items_json = []
            for it in sr.items.all():
                if it.product.track_inventory:
                    reserve_stock(
                        tenant=request.tenant, product=it.product, warehouse=sr.warehouse,
                        quantity=it.returned_quantity, variant=it.variant,
                    )
                SalesOrderItem.objects.create(
                    sales_order=rep_so, product=it.product, variant=it.variant,
                    product_name=it.product_name, sku=it.sku, unit_name=it.unit_name,
                    quantity=it.returned_quantity, unit_price=Decimal('0.00'),
                    reserved_quantity=it.returned_quantity,
                )
                rep_items_json.append(
                    {
                        'productId': str(it.product_id), 'productName': it.product_name, 'sku': it.sku,
                        'variantId': str(it.variant_id) if it.variant_id else None,
                        'variantName': it.variant.name if it.variant else None,
                        'quantity': float(it.returned_quantity),
                    }
                )
            rep_so.reserved_quantity = rep_so.total_quantity
            rep_so.save(update_fields=['reserved_quantity', 'updated_at'])

            rep = ReplacementOrder.objects.create(
                tenant=request.tenant,
                replacement_number=next_document_number(request.tenant, 'REP'),
                sales_return=sr,
                customer=sr.customer,
                warehouse=sr.warehouse,
                linked_sales_order=rep_so,
                items=rep_items_json,
                status=ReplacementOrder.Status.RESERVED,
                created_by_name=request.user.full_name or request.user.email,
            )
            return Response(ReplacementOrderSerializer(rep).data, status=status.HTTP_201_CREATED)
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        return Response(SalesReturnSerializer(_select_sr_qs(request.tenant).get(id=sr.id)).data, status=status.HTTP_200_OK)


class PurchaseReturnListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('returns.view',), 'POST': ('returns.create',)}
    pagination_class = None

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_purchases_list', responses={200: PurchaseReturnSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(PurchaseReturnSerializer(_select_pr_qs(request.tenant), many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_purchases_create', request=CreatePurchaseReturnSerializer, responses={201: PurchaseReturnSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreatePurchaseReturnSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            po = PurchaseOrder.objects.filter(id=data['purchase_order_id'], tenant=request.tenant).select_related('supplier').first()
            grn = GoodsReceiptNote.objects.filter(id=data['grn_id'], purchase_order=po, tenant=request.tenant).prefetch_related('items__po_item', 'items__product', 'items__variant').first() if po else None
            wh = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
            if po is None or grn is None or wh is None:
                raise AppBaseException('Valid PO, GRN, and warehouse are required.', code='INVALID_REFERENCE', status_code=404)
            bill = PurchaseBill.objects.filter(id=data['purchase_bill_id'], purchase_order=po).first() if data.get('purchase_bill_id') else None

            pr = PurchaseReturn.objects.create(
                tenant=request.tenant,
                return_number=next_document_number(request.tenant, 'PR-RET', data['return_date']),
                supplier=po.supplier,
                purchase_order=po,
                grn=grn,
                purchase_bill=bill,
                warehouse=wh,
                return_date=data['return_date'],
                reason=data['reason'],
                status=PurchaseReturn.Status.PENDING_APPROVAL if data.get('submit_for_approval', True) else PurchaseReturn.Status.DRAFT,
                notes=data.get('notes', '').strip(),
                created_by_name=request.user.full_name or request.user.email,
            )
            total_val = Decimal('0.00')
            for row in data['items']:
                grn_item = next(
                    (gi for gi in grn.items.all() if gi.product_id == row['product_id'] and gi.variant_id == row.get('variant_id')),
                    None,
                )
                if grn_item is None:
                    raise AppBaseException('Returned product is not part of the selected GRN.', code='INVALID_GRN_ITEM', status_code=400)
                prior_ret = (
                    PurchaseReturnItem.objects.filter(
                        purchase_return__grn=grn,
                        product=grn_item.product,
                        variant=grn_item.variant,
                    )
                    .exclude(purchase_return__status=PurchaseReturn.Status.CANCELLED)
                    .exclude(purchase_return_id=pr.id)
                    .aggregate(s=Sum('return_quantity'))['s']
                    or Decimal('0.000')
                )
                if row['return_quantity'] > max(Decimal('0.000'), grn_item.accepted_quantity - prior_ret):
                    raise AppBaseException(f'{grn_item.sku}: return quantity exceeds received balance on {grn.grn_number}.', code='OVER_RETURN_DISALLOWED', status_code=400)

                gst_rate = grn_item.po_item.gst_rate
                gross_line = round_money_dec(row['return_quantity'] * grn_item.unit_cost)
                gst_amt = round_money_dec(gross_line * Decimal(gst_rate) / Decimal('100'))
                line_total = round_money_dec(gross_line + gst_amt)
                total_val += line_total
                PurchaseReturnItem.objects.create(
                    purchase_return=pr, product=grn_item.product, variant=grn_item.variant,
                    product_name=grn_item.product_name, sku=grn_item.sku, unit_name=grn_item.unit_name,
                    received_quantity=grn_item.accepted_quantity, previously_returned_quantity=prior_ret,
                    return_quantity=row['return_quantity'], unit_cost=grn_item.unit_cost,
                    gst_rate=gst_rate, line_total=line_total, batch_number=row.get('batch_number', ''),
                    deduct_from=row.get('deduct_from', 'available'),
                )
            pr.total_return_value = total_val
            pr.save(update_fields=['total_return_value', 'updated_at'])
            return status.HTTP_201_CREATED, PurchaseReturnSerializer(_select_pr_qs(request.tenant).get(id=pr.id)).data

        st_code, payload = check_or_store_idempotency(tenant_id=request.tenant.id, endpoint='purchase_return_create', key=idem_key, fn=_execute)
        return Response(payload, status=st_code)


class PurchaseReturnActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        self.required_permissions = ('returns.approve',) if action == 'approve' else ('returns.process',)
        return super().get_permissions()

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_purchase_action', request=OpenApiTypes.OBJECT, responses={200: PurchaseReturnSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, return_id: str, action: str) -> Response:
        pr = (
            PurchaseReturn.objects.select_for_update(of=('self',))
            .filter(id=return_id, tenant=request.tenant)
            .select_related('supplier', 'purchase_order', 'grn', 'purchase_bill', 'warehouse')
            .prefetch_related('items__product', 'items__variant')
            .first()
        )
        if pr is None:
            raise AppBaseException('Purchase return not found.', code='RETURN_NOT_FOUND', status_code=404)

        if action == 'approve':
            pr.status = PurchaseReturn.Status.APPROVED
            pr.approved_by_name = request.user.full_name or request.user.email
            pr.save(update_fields=['status', 'approved_by_name', 'updated_at'])
        elif action in ('dispatch', 'complete'):
            if not pr.stock_deducted:
                for it in pr.items.all():
                    if not it.product.track_inventory:
                        continue
                    if it.deduct_from == 'damaged':
                        stk = InventoryStock.objects.select_for_update().filter(
                            tenant=request.tenant, product=it.product, variant=it.variant, warehouse=pr.warehouse
                        ).first()
                        if stk is None or stk.damaged_quantity < it.return_quantity:
                            raise AppBaseException(f'Insufficient damaged stock for {it.sku}.', code='INSUFFICIENT_DAMAGED_STOCK', status_code=400)
                        stk.damaged_quantity -= it.return_quantity
                        stk.save(update_fields=['damaged_quantity', 'updated_at'])
                        StockMovement.objects.create(
                            tenant=request.tenant, reference_number=pr.return_number, product=it.product, variant=it.variant,
                            warehouse=pr.warehouse, movement_type=StockMovement.MovementType.RETURN,
                            quantity_delta=-it.return_quantity,
                            quantity_after=stk.available_quantity + stk.reserved_quantity + stk.damaged_quantity,
                            unit_cost_minor=get_unit_wac_minor(request.tenant, it.product, it.variant),
                            total_cost_minor=0, performed_by=request.user,
                            performed_by_name=request.user.full_name or request.user.email,
                            notes=f'Returned damaged goods to supplier ({pr.return_number})',
                        )
                    else:
                        issue_physical_stock(
                            tenant=request.tenant, product=it.product, warehouse=pr.warehouse,
                            quantity=it.return_quantity, reference_number=pr.return_number,
                            movement_type=StockMovement.MovementType.RETURN, from_reserved=False,
                            variant=it.variant, performed_by=request.user,
                            performed_by_name=request.user.full_name or request.user.email,
                            notes=f'Returned to supplier ({pr.return_number})',
                        )

                summary = calculate_gst_document(
                    source_state=pr.supplier.state,
                    place_of_supply_state=pr.warehouse.state or request.tenant.state,
                    pricing_mode='exclusive',
                    lines=[{'quantity': it.return_quantity, 'unit_price': it.unit_cost, 'discount_percent': 0, 'gst_rate': it.gst_rate} for it in pr.items.all()],
                )
                if request.tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
                    summary = calculate_gst_document(
                        source_state=pr.supplier.state,
                        place_of_supply_state=pr.warehouse.state or request.tenant.state,
                        pricing_mode='exclusive',
                        lines=[{'quantity': it.return_quantity, 'unit_price': it.unit_cost, 'discount_percent': 0, 'gst_rate': 0} for it in pr.items.all()],
                    )
                note_lines = [
                    {
                        'productId': str(it.product_id), 'productName': it.product_name, 'sku': it.sku,
                        'quantity': float(it.return_quantity), 'unitPrice': float(it.unit_cost), 'gstRate': it.gst_rate,
                        'taxAmount': float(summary.lines[idx].cgst_amount + summary.lines[idx].sgst_amount + summary.lines[idx].igst_amount),
                        'lineTotal': float(summary.lines[idx].line_total),
                    }
                    for idx, it in enumerate(pr.items.all())
                ]
                applied = Decimal('0.00')
                unapplied = summary.grand_total
                if pr.purchase_bill and pr.purchase_bill.status not in (PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED):
                    bill = PurchaseBill.objects.select_for_update().get(id=pr.purchase_bill_id)
                    applied = min(bill.outstanding_amount, summary.grand_total)
                    unapplied = summary.grand_total - applied
                    bill.debited_amount += applied
                    bill.outstanding_amount -= applied
                    if bill.outstanding_amount == Decimal('0.00'):
                        bill.status = PurchaseBill.Status.PAID
                    bill.save(update_fields=['debited_amount', 'outstanding_amount', 'status', 'updated_at'])

                dn = DebitNote.objects.create(
                    tenant=request.tenant,
                    debit_note_number=next_document_number(request.tenant, 'DN'),
                    supplier=pr.supplier,
                    purchase_bill=pr.purchase_bill,
                    purchase_return=pr,
                    reason=pr.reason,
                    items=note_lines,
                    taxable_value=summary.taxable_value,
                    cgst_total=summary.cgst_total,
                    sgst_total=summary.sgst_total,
                    igst_total=summary.igst_total,
                    round_off=summary.round_off,
                    grand_total=summary.grand_total,
                    applied_amount=applied,
                    unapplied_amount=unapplied,
                    status=DebitNote.Status.APPLIED if unapplied == Decimal('0.00') else DebitNote.Status.ISSUED,
                    created_by_name=request.user.full_name or request.user.email,
                )
                Supplier.objects.filter(id=pr.supplier_id).update(outstanding_balance=F('outstanding_balance') - summary.grand_total)
                from apps.finance.posting import post_debit_note_journal
                post_debit_note_journal(dn, request.user.full_name or request.user.email)
                pr.stock_deducted = True
                pr.stock_deducted_at = timezone.now()

            pr.status = PurchaseReturn.Status.COMPLETED if action == 'complete' else PurchaseReturn.Status.DISPATCHED_TO_SUPPLIER
            pr.save()
        elif action == 'cancel':
            if pr.stock_deducted:
                raise AppBaseException('Stock-deducted purchase return cannot be cancelled.', code='ALREADY_DEDUCTED', status_code=400)
            pr.status = PurchaseReturn.Status.CANCELLED
            pr.save(update_fields=['status', 'updated_at'])
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        return Response(PurchaseReturnSerializer(_select_pr_qs(request.tenant).get(id=pr.id)).data, status=status.HTTP_200_OK)


class CreditNoteListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('returns.view', 'sales.view', 'finance.view', 'finance.view_subledgers')
    pagination_class = None

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_credit_notes_list', responses={200: CreditNoteSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = CreditNote.objects.filter(tenant=request.tenant).select_related('customer', 'invoice', 'sales_return')
        return Response(CreditNoteSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class DebitNoteListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('returns.view', 'purchases.view', 'finance.view', 'finance.view_subledgers')
    pagination_class = None

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_debit_notes_list', responses={200: DebitNoteSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = DebitNote.objects.filter(tenant=request.tenant).select_related('supplier', 'purchase_bill', 'purchase_return')
        return Response(DebitNoteSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class ReplacementOrderListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('returns.view',)
    pagination_class = None

    @extend_schema(tags=['Returns'], operation_id='tenants_returns_replacements_list', responses={200: ReplacementOrderSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = ReplacementOrder.objects.filter(tenant=request.tenant).select_related('sales_return', 'customer', 'warehouse', 'linked_sales_order')
        return Response(ReplacementOrderSerializer(qs, many=True).data, status=status.HTTP_200_OK)
