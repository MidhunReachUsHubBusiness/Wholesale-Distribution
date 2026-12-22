from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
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
from apps.inventory.models import StockMovement
from apps.inventory.services import issue_physical_stock, release_reservation, reserve_stock
from apps.purchasing.models import PurchaseBill
from apps.purchasing.serializers import PurchaseBillSerializer
from apps.suppliers.models import Supplier
from apps.tenancy.models import BusinessMembership, Tenant
from apps.warehouses.models import StorageLocation, Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasActiveTenantMembership, HasTenantPermission
from shared.utilities.gst import calculate_gst_document
from shared.utilities.pagination import StandardResultsSetPagination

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
from .serializers import (
    CreateSalesInvoiceSerializer,
    CreateSalesOrderSerializer,
    CreateSalesQuotationSerializer,
    DispatchRecordSerializer,
    PackingRecordSerializer,
    PaymentRecordSerializer,
    PickingListSerializer,
    RecordPaymentInputSerializer,
    SalesInvoiceSerializer,
    SalesOrderSerializer,
    SalesQuotationSerializer,
)


def _append_so_timeline(so: SalesOrder, ev_type: str, label: str, user, details: str) -> None:
    tl = list(so.timeline or [])
    tl.append(
        {
            'id': f'tl-{timezone.now().timestamp():.6f}',
            'type': ev_type,
            'label': label,
            'actorName': user.full_name or user.email,
            'details': details,
            'timestamp': timezone.now().isoformat(),
        }
    )
    so.timeline = tl


def _confirm_so_internal(*, so: SalesOrder, user) -> SalesOrder:
    if so.stock_reserved:
        raise AppBaseException('Sales order stock is already confirmed and reserved.', code='ALREADY_CONFIRMED', status_code=409)
    if so.status not in (SalesOrder.Status.DRAFT, SalesOrder.Status.PENDING_APPROVAL):
        raise AppBaseException(f'Sales order in status "{so.status}" cannot be confirmed.', code='INVALID_STATUS', status_code=400)
    if so.credit_limit_warning and not so.credit_override_approved:
        raise AppBaseException(
            so.credit_limit_warning,
            code='CREDIT_LIMIT_EXCEEDED',
            status_code=400,
        )

    for item in so.items.select_related('product', 'variant').all():
        if item.product.track_inventory:
            reserve_stock(
                tenant=so.tenant,
                product=item.product,
                warehouse=so.warehouse,
                quantity=item.quantity,
                variant=item.variant,
            )
            item.reserved_quantity = item.quantity
            item.save(update_fields=['reserved_quantity', 'updated_at'])

    so.reserved_quantity = so.total_quantity
    so.stock_reserved = True
    so.status = SalesOrder.Status.CONFIRMED
    so.fulfilment_status = SalesOrder.FulfilmentStatus.RESERVED
    _append_so_timeline(so, 'confirmed', 'Order Confirmed & Stock Reserved', user, f'Reserved {so.total_quantity} units in {so.warehouse.name}.')
    so.save()

    pick = PickingList.objects.create(
        tenant=so.tenant,
        picking_number=next_document_number(so.tenant, 'PICK'),
        sales_order=so,
        warehouse=so.warehouse,
        status=PickingList.Status.PENDING,
        notes=f'Auto-generated on confirmation of {so.order_number}',
    )
    for item in so.items.select_related('product', 'variant').all():
        PickingItem.objects.create(
            picking_list=pick,
            sales_order_item=item,
            product=item.product,
            variant=item.variant,
            product_name=item.product_name,
            sku=item.sku,
            unit_name=item.unit_name,
            required_quantity=item.quantity,
            remaining_quantity=item.quantity,
            status='pending',
        )
    if not so.is_replacement_order:
        from apps.automation.services import emit_domain_event
        emit_domain_event(
            tenant=so.tenant,
            event_type='order.confirmed',
            entity_type='sales_order',
            entity_id=so.id,
            entity_number=so.order_number,
            actor_user_id=str(user.id),
            actor_name=user.full_name or user.email,
            payload={
                'customerId': str(so.customer_id),
                'customerName': so.customer.name,
                'orderTotal': float(so.grand_total),
                'summary': f'Sales order {so.order_number} confirmed for {so.customer.name} ({pick.picking_number} queued).',
            },
        )
    return so


def _create_so_internal(*, tenant, user, tenant_permissions: set[str], membership, data: dict) -> SalesOrder:
    customer = Customer.objects.filter(id=data['customer_id'], tenant=tenant).select_related('group').first()
    wh = Warehouse.objects.filter(id=data['warehouse_id'], tenant=tenant).first()
    if customer is None or wh is None:
        raise AppBaseException('Valid customer and warehouse are required.', code='INVALID_REFERENCE', status_code=400)

    billing = data.get('billing_address') or customer.billing_address
    shipping = data.get('shipping_address') or customer.shipping_address
    place_state = (shipping or billing or {}).get('state', '') or tenant.state

    gst_inputs = []
    resolved = []
    total_qty = Decimal('0.000')
    for row in data['items']:
        prod = Product.objects.filter(id=row['product_id'], tenant=tenant).select_related('primary_unit').first()
        if prod is None:
            raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
        var = (
            ProductVariant.objects.filter(id=row['variant_id'], product=prod, tenant=tenant).first()
            if row.get('variant_id')
            else None
        )
        qty = Decimal(str(row['quantity']))
        unit_price = Decimal(str(row['unit_price']))
        min_floor = prod.min_selling_price
        overridden = unit_price < min_floor
        if overridden and not membership.is_owner and 'sales.approve_discount' not in tenant_permissions:
            raise AppBaseException(
                f'{prod.sku}: unit price ({unit_price}) is below minimum selling price ({min_floor}) and requires sales.approve_discount permission.',
                code='PRICE_OVERRIDE_REQUIRES_APPROVAL',
                status_code=403,
            )
        total_qty += qty
        gst_inputs.append(
            {
                'quantity': qty,
                'unit_price': unit_price,
                'discount_percent': row.get('discount_percent', Decimal('0.00')),
                'gst_rate': row.get('gst_rate', prod.gst_rate),
            }
        )
        resolved.append((prod, var, row, overridden))

    summary = calculate_gst_document(
        source_state=wh.state or tenant.state,
        place_of_supply_state=place_state,
        pricing_mode=data.get('pricing_mode', 'exclusive'),
        order_discount_amount=data.get('order_discount', Decimal('0.00')),
        additional_charges=data.get('additional_charges', Decimal('0.00')),
        lines=gst_inputs,
    )
    if tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
        raise AppBaseException(
            f'Tenant registration "{tenant.tax_registration_type}" cannot charge Indian GST ({summary.tax_total}).',
            code='TAX_REGIME_GST_DISALLOWED',
            status_code=400,
        )

    projected = customer.outstanding_balance + summary.grand_total
    credit_warning = ''
    if customer.credit_limit > Decimal('0.00') and projected > customer.credit_limit:
        credit_warning = (
            f'Projected exposure ({projected}) exceeds credit limit ({customer.credit_limit}) for {customer.name}.'
        )
    override_approved = False
    override_by = ''
    if data.get('approve_credit_override'):
        if not membership.is_owner and 'sales.approve_discount' not in tenant_permissions:
            raise AppBaseException(
                'Credit override requires sales.approve_discount permission.',
                code='CREDIT_OVERRIDE_DENIED',
                status_code=403,
            )
        override_approved = True
        override_by = user.full_name or user.email

    exec_emp = (
        BusinessMembership.objects.filter(id=data['sales_executive_id'], tenant=tenant).select_related('user').first()
        if data.get('sales_executive_id')
        else membership
    )
    quot = (
        SalesQuotation.objects.filter(id=data['quotation_id'], tenant=tenant).first()
        if data.get('quotation_id')
        else None
    )

    so = SalesOrder.objects.create(
        tenant=tenant,
        order_number=next_document_number(tenant, 'SO', data.get('order_date')),
        customer=customer,
        pricing_level=customer.default_price_level,
        customer_credit_limit=customer.credit_limit,
        customer_outstanding_at_order=customer.outstanding_balance,
        billing_address=billing,
        shipping_address=shipping,
        warehouse=wh,
        order_date=data['order_date'],
        expected_delivery_date=data.get('expected_delivery_date'),
        sales_executive=exec_emp,
        sales_executive_name=exec_emp.user.full_name if exec_emp else (user.full_name or user.email),
        customer_reference=data.get('customer_reference', '').strip(),
        payment_terms=data.get('payment_terms') or customer.payment_terms,
        supply_type=summary.supply_type,
        pricing_mode=summary.pricing_mode,
        subtotal=summary.subtotal_gross,
        item_discounts=summary.item_discount_total,
        order_discount=summary.order_discount_amount,
        additional_charges=summary.additional_charges,
        taxable_value=summary.taxable_value,
        cgst_total=summary.cgst_total,
        sgst_total=summary.sgst_total,
        igst_total=summary.igst_total,
        round_off=summary.round_off,
        grand_total=summary.grand_total,
        total_quantity=total_qty,
        credit_limit_warning=credit_warning,
        credit_override_approved=override_approved,
        credit_override_by_name=override_by,
        quotation=quot,
        notes=data.get('notes', '').strip(),
        created_by_name=user.full_name or user.email,
    )
    for idx, (prod, var, row, overridden) in enumerate(resolved):
        calc = summary.lines[idx]
        SalesOrderItem.objects.create(
            sales_order=so,
            product=prod,
            variant=var,
            product_name=prod.name,
            sku=var.sku if var else prod.sku,
            hsn_code=row.get('hsn_code', ''),
            unit_name=prod.primary_unit.name,
            quantity=row['quantity'],
            unit_price=row['unit_price'],
            min_selling_price=prod.min_selling_price,
            discount_percent=row.get('discount_percent', Decimal('0.00')),
            discount_amount=calc.discount_amount,
            gst_rate=row.get('gst_rate', prod.gst_rate),
            taxable_value=calc.taxable_value,
            cgst_amount=calc.cgst_amount,
            sgst_amount=calc.sgst_amount,
            igst_amount=calc.igst_amount,
            line_total=calc.line_total,
            price_overridden=overridden,
        )

    _append_so_timeline(so, 'created', 'Sales Order Created', user, f'Created {so.order_number}.')
    so.save(update_fields=['timeline', 'updated_at'])

    if data.get('confirm_immediately'):
        if 'sales.confirm_order' not in tenant_permissions and not membership.is_owner:
            raise AppBaseException('Missing permission sales.confirm_order.', code='PERMISSION_DENIED', status_code=403)
        _confirm_so_internal(so=so, user=user)

    if quot is not None:
        quot.status = SalesQuotation.Status.CONVERTED
        quot.converted_order_id = so.id
        quot.converted_order_number = so.order_number
        quot.save(update_fields=['status', 'converted_order_id', 'converted_order_number', 'updated_at'])

    return (
        SalesOrder.objects.filter(id=so.id)
        .select_related('customer__group', 'warehouse', 'quotation')
        .prefetch_related('items__variant')
        .get()
    )


class SalesDashboardView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.view',)

    @extend_schema(tags=['Sales'], operation_id='tenants_sales_dashboard_retrieve', responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, tenant_id: str) -> Response:
        orders = list(
            SalesOrder.objects.filter(tenant=request.tenant)
            .select_related('customer')
            .prefetch_related('items__product__category')
        )
        non_cancelled = [o for o in orders if o.status != SalesOrder.Status.CANCELLED]
        total_sales_val = sum((o.grand_total for o in non_cancelled), Decimal('0.00'))
        outstanding_val = (
            SalesInvoice.objects.filter(tenant=request.tenant)
            .exclude(status__in=(SalesInvoice.Status.CANCELLED, SalesInvoice.Status.PAID))
            .values_list('outstanding_amount', flat=True)
        )
        outstanding_sum = sum(outstanding_val, Decimal('0.00'))

        status_dist: dict[str, tuple[int, Decimal]] = {}
        by_cust: dict[str, dict] = {}
        top_prods: dict[str, dict] = {}
        by_cat: dict[str, Decimal] = {}
        monthly: dict[str, Decimal] = {}

        for o in orders:
            cnt, val = status_dist.get(o.status, (0, Decimal('0.00')))
            status_dist[o.status] = (cnt + 1, val + o.grand_total)
            if o.status == SalesOrder.Status.CANCELLED:
                continue
            ce = by_cust.setdefault(str(o.customer_id), {'customerId': str(o.customer_id), 'customerName': o.customer.name, 'orderCount': 0, 'totalValue': Decimal('0.00')})
            ce['orderCount'] += 1
            ce['totalValue'] += o.grand_total
            m = o.order_date.strftime('%Y-%m')
            monthly[m] = monthly.get(m, Decimal('0.00')) + o.grand_total
            for it in o.items.all():
                pe = top_prods.setdefault(str(it.product_id), {'productId': str(it.product_id), 'productName': it.product_name, 'sku': it.sku, 'totalQuantity': Decimal('0.000'), 'totalRevenue': Decimal('0.00')})
                pe['totalQuantity'] += it.quantity
                pe['totalRevenue'] += it.line_total
                cname = it.product.category.name if it.product.category else 'General'
                by_cat[cname] = by_cat.get(cname, Decimal('0.00')) + it.line_total

        return Response(
            {
                'total_orders': len(orders),
                'pending_orders': sum(1 for o in orders if o.status in (SalesOrder.Status.DRAFT, SalesOrder.Status.PENDING_APPROVAL)),
                'confirmed_orders': sum(1 for o in orders if o.status == SalesOrder.Status.CONFIRMED),
                'awaiting_fulfilment': sum(1 for o in orders if o.status in (SalesOrder.Status.CONFIRMED, SalesOrder.Status.PICKING, SalesOrder.Status.PACKING, SalesOrder.Status.READY_FOR_DISPATCH)),
                'completed_orders': sum(1 for o in orders if o.status == SalesOrder.Status.DELIVERED),
                'total_sales_value': float(total_sales_val),
                'outstanding_sales_value': float(outstanding_sum),
                'status_distribution': [{'status': st, 'label': st.replace('_', ' ').title(), 'count': c, 'value': float(v)} for st, (c, v) in status_dist.items()],
                'sales_by_customer': [{**v, 'totalValue': float(v['totalValue'])} for v in sorted(by_cust.values(), key=lambda x: x['totalValue'], reverse=True)[:8]],
                'top_selling_products': [{'productId': v['productId'], 'productName': v['productName'], 'sku': v['sku'], 'totalQuantity': float(v['totalQuantity']), 'totalRevenue': float(v['totalRevenue'])} for v in sorted(top_prods.values(), key=lambda x: x['totalRevenue'], reverse=True)[:8]],
                'sales_by_category': [{'categoryName': k, 'value': float(v)} for k, v in by_cat.items()],
                'monthly_sales': [{'month': k, 'value': float(v)} for k, v in sorted(monthly.items())],
            },
            status=status.HTTP_200_OK,
        )


class SalesQuotationListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('sales.view',), 'POST': ('sales.create_quotation',)}
    pagination_class = None

    @extend_schema(tags=['Sales'], operation_id='tenants_sales_quotations_list', responses={200: SalesQuotationSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = SalesQuotation.objects.filter(tenant=request.tenant).select_related('customer__group', 'warehouse').prefetch_related('items__variant')
        return Response(SalesQuotationSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Sales'],
        operation_id='tenants_sales_quotations_create',
        request=CreateSalesQuotationSerializer,
        responses={201: SalesQuotationSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateSalesQuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        customer = Customer.objects.filter(id=data['customer_id'], tenant=request.tenant).first()
        wh = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
        if customer is None or wh is None:
            raise AppBaseException('Customer and warehouse are required.', code='INVALID_REFERENCE', status_code=400)

        billing = data.get('billing_address') or customer.billing_address
        shipping = data.get('shipping_address') or customer.shipping_address
        gst_inputs, resolved = [], []
        for row in data['items']:
            prod = Product.objects.filter(id=row['product_id'], tenant=request.tenant).select_related('primary_unit').first()
            if prod is None:
                raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
            var = ProductVariant.objects.filter(id=row['variant_id'], product=prod, tenant=request.tenant).first() if row.get('variant_id') else None
            overridden = Decimal(str(row['unit_price'])) < prod.min_selling_price
            gst_inputs.append({'quantity': row['quantity'], 'unit_price': row['unit_price'], 'discount_percent': row.get('discount_percent', Decimal('0.00')), 'gst_rate': row.get('gst_rate', prod.gst_rate)})
            resolved.append((prod, var, row, overridden))

        summary = calculate_gst_document(
            source_state=wh.state or request.tenant.state,
            place_of_supply_state=(shipping or billing or {}).get('state', '') or request.tenant.state,
            pricing_mode=data.get('pricing_mode', 'exclusive'),
            order_discount_amount=data.get('order_discount', Decimal('0.00')),
            additional_charges=data.get('additional_charges', Decimal('0.00')),
            lines=gst_inputs,
        )
        quot = SalesQuotation.objects.create(
            tenant=request.tenant,
            quotation_number=next_document_number(request.tenant, 'QTN', data['quotation_date']),
            customer=customer,
            pricing_level=customer.default_price_level,
            quotation_date=data['quotation_date'],
            expiry_date=data['expiry_date'],
            billing_address=billing,
            shipping_address=shipping,
            warehouse=wh,
            supply_type=summary.supply_type,
            pricing_mode=summary.pricing_mode,
            subtotal=summary.subtotal_gross,
            item_discounts=summary.item_discount_total,
            order_discount=summary.order_discount_amount,
            additional_charges=summary.additional_charges,
            taxable_value=summary.taxable_value,
            cgst_total=summary.cgst_total,
            sgst_total=summary.sgst_total,
            igst_total=summary.igst_total,
            round_off=summary.round_off,
            grand_total=summary.grand_total,
            notes=data.get('notes', '').strip(),
            terms_and_conditions=data.get('terms_and_conditions', '').strip(),
            created_by_name=request.user.full_name or request.user.email,
        )
        for idx, (prod, var, row, overridden) in enumerate(resolved):
            c = summary.lines[idx]
            SalesQuotationItem.objects.create(
                quotation=quot,
                product=prod,
                variant=var,
                product_name=prod.name,
                sku=var.sku if var else prod.sku,
                hsn_code=row.get('hsn_code', ''),
                unit_name=prod.primary_unit.name,
                quantity=row['quantity'],
                unit_price=row['unit_price'],
                min_selling_price=prod.min_selling_price,
                discount_percent=row.get('discount_percent', Decimal('0.00')),
                discount_amount=c.discount_amount,
                gst_rate=row.get('gst_rate', prod.gst_rate),
                taxable_value=c.taxable_value,
                cgst_amount=c.cgst_amount,
                sgst_amount=c.sgst_amount,
                igst_amount=c.igst_amount,
                line_total=c.line_total,
                price_overridden=overridden,
            )
        quot = SalesQuotation.objects.filter(id=quot.id).select_related('customer__group', 'warehouse').prefetch_related('items__variant').get()
        return Response(SalesQuotationSerializer(quot).data, status=status.HTTP_201_CREATED)


class SalesQuotationActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        if self.kwargs.get('action') == 'convert-to-order':
            self.required_permissions = ('sales.create_order',)
        else:
            self.required_permissions = ('sales.create_quotation',)
        return super().get_permissions()

    @extend_schema(tags=['Sales'], operation_id='tenants_sales_quotation_action', request=OpenApiTypes.OBJECT, responses={200: SalesQuotationSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, quotation_id: str, action: str) -> Response:
        quot = SalesQuotation.objects.select_for_update().filter(id=quotation_id, tenant=request.tenant).prefetch_related('items').first()
        if quot is None:
            raise AppBaseException('Sales quotation not found.', code='QUOTATION_NOT_FOUND', status_code=404)

        if action == 'send':
            quot.status = SalesQuotation.Status.SENT
            quot.save(update_fields=['status', 'updated_at'])
        elif action == 'accept':
            quot.status = SalesQuotation.Status.ACCEPTED
            quot.save(update_fields=['status', 'updated_at'])
        elif action == 'reject':
            quot.status = SalesQuotation.Status.REJECTED
            quot.save(update_fields=['status', 'updated_at'])
        elif action == 'duplicate':
            dup = SalesQuotation.objects.create(
                tenant=request.tenant,
                quotation_number=next_document_number(request.tenant, 'QTN'),
                customer=quot.customer,
                pricing_level=quot.pricing_level,
                quotation_date=timezone.localdate(),
                expiry_date=timezone.localdate() + timedelta(days=14),
                billing_address=quot.billing_address,
                shipping_address=quot.shipping_address,
                warehouse=quot.warehouse,
                supply_type=quot.supply_type,
                pricing_mode=quot.pricing_mode,
                subtotal=quot.subtotal,
                item_discounts=quot.item_discounts,
                order_discount=quot.order_discount,
                additional_charges=quot.additional_charges,
                taxable_value=quot.taxable_value,
                cgst_total=quot.cgst_total,
                sgst_total=quot.sgst_total,
                igst_total=quot.igst_total,
                round_off=quot.round_off,
                grand_total=quot.grand_total,
                status=SalesQuotation.Status.DRAFT,
                notes=quot.notes,
                terms_and_conditions=quot.terms_and_conditions,
                created_by_name=request.user.full_name or request.user.email,
            )
            for it in quot.items.all():
                SalesQuotationItem.objects.create(
                    quotation=dup, product=it.product, variant=it.variant, product_name=it.product_name,
                    sku=it.sku, hsn_code=it.hsn_code, unit_name=it.unit_name, quantity=it.quantity,
                    unit_price=it.unit_price, min_selling_price=it.min_selling_price,
                    discount_percent=it.discount_percent, discount_amount=it.discount_amount,
                    gst_rate=it.gst_rate, taxable_value=it.taxable_value, cgst_amount=it.cgst_amount,
                    sgst_amount=it.sgst_amount, igst_amount=it.igst_amount, line_total=it.line_total,
                    price_overridden=it.price_overridden,
                )
            return Response(SalesQuotationSerializer(dup).data, status=status.HTTP_201_CREATED)
        elif action == 'convert-to-order':
            so = _create_so_internal(
                tenant=request.tenant,
                user=request.user,
                tenant_permissions=request.tenant_permissions,
                membership=request.membership,
                data={
                    'customer_id': quot.customer_id,
                    'warehouse_id': quot.warehouse_id,
                    'order_date': timezone.localdate(),
                    'billing_address': quot.billing_address,
                    'shipping_address': quot.shipping_address,
                    'pricing_mode': quot.pricing_mode,
                    'order_discount': quot.order_discount,
                    'additional_charges': quot.additional_charges,
                    'quotation_id': quot.id,
                    'confirm_immediately': bool(request.data.get('confirm_immediately') or request.data.get('confirmImmediately')),
                    'items': [
                        {
                            'product_id': it.product_id,
                            'variant_id': it.variant_id,
                            'quantity': it.quantity,
                            'unit_price': it.unit_price,
                            'discount_percent': it.discount_percent,
                            'gst_rate': it.gst_rate,
                            'hsn_code': it.hsn_code,
                        }
                        for it in quot.items.all()
                    ],
                },
            )
            return Response(SalesOrderSerializer(so).data, status=status.HTTP_201_CREATED)
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        return Response(SalesQuotationSerializer(quot).data, status=status.HTTP_200_OK)


class SalesOrderListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('sales.view',), 'POST': ('sales.create_order',)}

    @extend_schema(
        tags=['Sales'],
        operation_id='tenants_sales_orders_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('customerId', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: SalesOrderSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = SalesOrder.objects.filter(tenant=request.tenant).select_related('customer__group', 'warehouse', 'quotation').prefetch_related('items__variant')
        search = (request.query_params.get('search') or '').strip()
        so_status = (request.query_params.get('status') or 'all').strip()
        cust_id = (request.query_params.get('customerId') or 'all').strip()
        if search:
            qs = qs.filter(Q(order_number__icontains=search) | Q(customer__name__icontains=search) | Q(customer_reference__icontains=search))
        if so_status != 'all':
            qs = qs.filter(status=so_status)
        if cust_id != 'all':
            qs = qs.filter(customer_id=cust_id)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(SalesOrderSerializer(page, many=True).data)

    @extend_schema(
        tags=['Sales'],
        operation_id='tenants_sales_orders_create',
        request=CreateSalesOrderSerializer,
        responses={201: SalesOrderSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateSalesOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            so = _create_so_internal(
                tenant=request.tenant,
                user=request.user,
                tenant_permissions=request.tenant_permissions,
                membership=request.membership,
                data=data,
            )
            return status.HTTP_201_CREATED, SalesOrderSerializer(so).data

        code, body = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint='sales_order_create',
            key=idem_key,
            fn=_execute,
        )
        return Response(body, status=code)


class SalesOrderDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.view',)

    @extend_schema(tags=['Sales'], operation_id='tenants_sales_orders_retrieve', responses={200: SalesOrderSerializer})
    def get(self, request: Request, tenant_id: str, order_id: str) -> Response:
        so = (
            SalesOrder.objects.filter(id=order_id, tenant=request.tenant)
            .select_related('customer__group', 'warehouse', 'quotation')
            .prefetch_related('items__variant')
            .first()
        )
        if so is None:
            raise AppBaseException('Sales order not found.', code='ORDER_NOT_FOUND', status_code=404)
        return Response(SalesOrderSerializer(so).data, status=status.HTTP_200_OK)


class SalesOrderActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        if action == 'confirm':
            self.required_permissions = ('sales.confirm_order',)
        elif action == 'cancel':
            self.required_permissions = ('sales.cancel_order',)
        elif action == 'approve-credit':
            self.required_permissions = ('sales.approve_discount',)
        else:
            self.required_permissions = ('sales.create_order',)
        return super().get_permissions()

    @extend_schema(tags=['Sales'], operation_id='tenants_sales_order_action', request=OpenApiTypes.OBJECT, responses={200: SalesOrderSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, order_id: str, action: str) -> Response:
        so = (
            SalesOrder.objects.select_for_update()
            .filter(id=order_id, tenant=request.tenant)
            .select_related('warehouse', 'customer')
            .prefetch_related('items__product', 'items__variant')
            .first()
        )
        if so is None:
            raise AppBaseException('Sales order not found.', code='ORDER_NOT_FOUND', status_code=404)

        if action == 'approve-credit':
            so.credit_override_approved = True
            so.credit_override_by_name = request.user.full_name or request.user.email
            _append_so_timeline(so, 'confirmed', 'Credit Limit Override Approved', request.user, 'Credit exposure override approved.')
            so.save()
        elif action == 'confirm':
            _confirm_so_internal(so=so, user=request.user)
        elif action == 'cancel':
            if so.dispatched_quantity > Decimal('0.000'):
                raise AppBaseException('Dispatched orders cannot be cancelled.', code='ORDER_ALREADY_DISPATCHED', status_code=400)
            if so.invoices.exclude(status=SalesInvoice.Status.CANCELLED).exists():
                raise AppBaseException('Cancel active invoices before cancelling the sales order.', code='ORDER_HAS_ACTIVE_INVOICES', status_code=400)
            if so.stock_reserved:
                for it in so.items.select_related('product', 'variant').all():
                    if it.reserved_quantity > Decimal('0.000') and it.product.track_inventory:
                        release_reservation(
                            tenant=request.tenant,
                            product=it.product,
                            warehouse=so.warehouse,
                            quantity=it.reserved_quantity,
                            variant=it.variant,
                        )
                        it.reserved_quantity = Decimal('0.000')
                        it.save(update_fields=['reserved_quantity', 'updated_at'])
                so.stock_reserved = False
                so.reserved_quantity = Decimal('0.000')
            PickingList.objects.filter(sales_order=so).exclude(status=PickingList.Status.COMPLETED).update(
                status=PickingList.Status.CANCELLED
            )
            so.status = SalesOrder.Status.CANCELLED
            _append_so_timeline(so, 'cancelled', 'Sales Order Cancelled', request.user, str(request.data.get('reason') or 'Cancelled & reservation released.'))
            so.save()
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        so = SalesOrder.objects.filter(id=so.id).select_related('customer__group', 'warehouse', 'quotation').prefetch_related('items__variant').get()
        return Response(SalesOrderSerializer(so).data, status=status.HTTP_200_OK)


class FulfilmentDashboardView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('fulfilment.view',)

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_dashboard_retrieve', responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, tenant_id: str) -> Response:
        picks = PickingList.objects.filter(tenant=request.tenant)
        packs = PackingRecord.objects.filter(tenant=request.tenant)
        disps = DispatchRecord.objects.filter(tenant=request.tenant)
        return Response(
            {
                'awaiting_picking': picks.filter(status__in=(PickingList.Status.PENDING, PickingList.Status.ASSIGNED)).count(),
                'picking_in_progress': picks.filter(status__in=(PickingList.Status.IN_PROGRESS, PickingList.Status.PARTIALLY_PICKED)).count(),
                'awaiting_packing': picks.filter(status=PickingList.Status.COMPLETED).exclude(packing_records__status=PackingRecord.Status.PACKED).count(),
                'packed_orders': packs.filter(status=PackingRecord.Status.PACKED).count(),
                'ready_for_dispatch': disps.filter(status__in=(DispatchRecord.Status.PREPARING, DispatchRecord.Status.READY_FOR_DISPATCH)).count(),
                'partially_fulfilled': SalesOrder.objects.filter(tenant=request.tenant, status=SalesOrder.Status.PARTIALLY_DISPATCHED).count(),
                'in_transit_or_dispatched': disps.filter(status__in=(DispatchRecord.Status.DISPATCHED, DispatchRecord.Status.IN_TRANSIT)).count(),
                'delivered_count': disps.filter(status=DispatchRecord.Status.DELIVERED).count(),
            },
            status=status.HTTP_200_OK,
        )


class PickingListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('fulfilment.view',), 'POST': ('fulfilment.assign_picking',)}
    pagination_class = None

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_picking_list', responses={200: PickingListSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = PickingList.objects.filter(tenant=request.tenant).select_related('sales_order__customer', 'warehouse').prefetch_related('items__variant', 'items__storage_location')
        return Response(PickingListSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_picking_create', request=OpenApiTypes.OBJECT, responses={201: PickingListSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        so_id = request.data.get('sales_order_id') or request.data.get('salesOrderId')
        so = SalesOrder.objects.filter(id=so_id, tenant=request.tenant).select_related('warehouse').prefetch_related('items__product', 'items__variant').first()
        if so is None:
            raise AppBaseException('Sales order not found.', code='ORDER_NOT_FOUND', status_code=404)
        pick = PickingList.objects.create(
            tenant=request.tenant,
            picking_number=next_document_number(request.tenant, 'PICK'),
            sales_order=so,
            warehouse=so.warehouse,
            notes=str(request.data.get('notes') or ''),
        )
        for it in so.items.all():
            rem = max(Decimal('0.000'), it.quantity - it.picked_quantity)
            if rem > Decimal('0.000'):
                PickingItem.objects.create(
                    picking_list=pick, sales_order_item=it, product=it.product, variant=it.variant,
                    product_name=it.product_name, sku=it.sku, unit_name=it.unit_name,
                    required_quantity=rem, remaining_quantity=rem,
                )
        return Response(PickingListSerializer(pick).data, status=status.HTTP_201_CREATED)


class PickingActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        self.required_permissions = ('fulfilment.assign_picking',) if self.kwargs.get('action') == 'assign' else ('fulfilment.perform_picking',)
        return super().get_permissions()

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_picking_action', request=OpenApiTypes.OBJECT, responses={200: PickingListSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, picking_id: str, action: str) -> Response:
        pick = PickingList.objects.select_for_update().filter(id=picking_id, tenant=request.tenant).select_related('sales_order').prefetch_related('items__sales_order_item').first()
        if pick is None:
            raise AppBaseException('Picking list not found.', code='PICKING_NOT_FOUND', status_code=404)

        if action == 'assign':
            emp_id = request.data.get('employee_id') or request.data.get('employeeId')
            emp = BusinessMembership.objects.filter(id=emp_id, tenant=request.tenant).select_related('user').first()
            if emp is None:
                raise AppBaseException('Employee not found.', code='EMPLOYEE_NOT_FOUND', status_code=404)
            pick.assigned_employee = emp
            pick.assigned_employee_name = emp.user.full_name or emp.user.email
            if pick.status == PickingList.Status.PENDING:
                pick.status = PickingList.Status.ASSIGNED
            pick.save()
        elif action == 'update-item':
            item_id = request.data.get('item_id') or request.data.get('itemId')
            qty = Decimal(str(request.data.get('picked_quantity') if 'picked_quantity' in request.data else request.data.get('pickedQuantity', 0)))
            item = pick.items.filter(id=item_id).first()
            if item is None:
                raise AppBaseException('Picking item not found.', code='ITEM_NOT_FOUND', status_code=404)
            if qty < Decimal('0.000') or qty > item.required_quantity:
                raise AppBaseException('Invalid picked quantity.', code='INVALID_QUANTITY', status_code=400)
            item.picked_quantity = qty
            item.remaining_quantity = item.required_quantity - qty
            item.status = 'picked' if item.remaining_quantity == Decimal('0.000') else ('partial' if qty > Decimal('0.000') else 'pending')
            item.save()
            item.sales_order_item.picked_quantity = qty
            item.sales_order_item.save(update_fields=['picked_quantity', 'updated_at'])
            pick.status = PickingList.Status.IN_PROGRESS
            pick.save(update_fields=['status', 'updated_at'])
        elif action == 'complete':
            for item in pick.items.all():
                if item.picked_quantity == Decimal('0.000'):
                    item.picked_quantity = item.required_quantity
                    item.remaining_quantity = Decimal('0.000')
                    item.status = 'picked'
                    item.save()
                    item.sales_order_item.picked_quantity = item.sales_order_item.quantity
                    item.sales_order_item.save(update_fields=['picked_quantity', 'updated_at'])
            pick.status = PickingList.Status.COMPLETED
            pick.completed_at = timezone.now()
            pick.save()
            so = pick.sales_order
            so.picked_quantity = sum(i.picked_quantity for i in so.items.all())
            so.status = SalesOrder.Status.PICKING
            so.fulfilment_status = SalesOrder.FulfilmentStatus.PICKING
            _append_so_timeline(so, 'picking_started', 'Picking Completed', request.user, f'Completed picking list {pick.picking_number}.')
            so.save()
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        return Response(PickingListSerializer(pick).data, status=status.HTTP_200_OK)


class PackingRecordView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('fulfilment.view',), 'POST': ('fulfilment.manage_packing',)}
    pagination_class = None

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_packing_list', responses={200: PackingRecordSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = PackingRecord.objects.filter(tenant=request.tenant).select_related('sales_order__customer', 'picking_list', 'warehouse')
        return Response(PackingRecordSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_packing_create', request=OpenApiTypes.OBJECT, responses={201: PackingRecordSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        pick_id = request.data.get('picking_list_id') or request.data.get('pickingListId')
        pick = PickingList.objects.filter(id=pick_id, tenant=request.tenant).select_related('sales_order', 'warehouse').prefetch_related('items__sales_order_item').first()
        if pick is None:
            raise AppBaseException('Picking list not found.', code='PICKING_NOT_FOUND', status_code=404)
        packages = request.data.get('packages') or []
        total_weight = Decimal(str(request.data.get('total_weight_kg') or request.data.get('totalWeightKg') or '1.00'))

        pack = PackingRecord.objects.create(
            tenant=request.tenant,
            packing_number=next_document_number(request.tenant, 'PACK'),
            sales_order=pick.sales_order,
            picking_list=pick,
            warehouse=pick.warehouse,
            packing_employee=request.membership,
            packing_employee_name=request.user.full_name or request.user.email,
            package_count=max(1, len(packages) or int(request.data.get('packageCount') or 1)),
            total_weight_kg=total_weight,
            status=PackingRecord.Status.PACKED,
            packages=packages,
            notes=str(request.data.get('notes') or ''),
        )
        so = pick.sales_order
        for it in pick.items.all():
            it.sales_order_item.packed_quantity = it.picked_quantity or it.required_quantity
            it.sales_order_item.save(update_fields=['packed_quantity', 'updated_at'])
        so.packed_quantity = sum(i.packed_quantity for i in so.items.all())
        so.status = SalesOrder.Status.PACKING
        so.fulfilment_status = SalesOrder.FulfilmentStatus.PACKED
        _append_so_timeline(so, 'packed', 'Order Packed', request.user, f'Packed {pack.package_count} package(s) on {pack.packing_number}.')
        so.save()
        return Response(PackingRecordSerializer(pack).data, status=status.HTTP_201_CREATED)


class DispatchListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('fulfilment.view',), 'POST': ('fulfilment.prepare_dispatch',)}
    pagination_class = None

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_dispatches_list', responses={200: DispatchRecordSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = DispatchRecord.objects.filter(tenant=request.tenant).select_related('sales_order', 'packing_record', 'customer', 'warehouse').prefetch_related('items__variant', 'invoices')
        return Response(DispatchRecordSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_dispatches_create', request=OpenApiTypes.OBJECT, responses={201: DispatchRecordSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        so_id = request.data.get('sales_order_id') or request.data.get('salesOrderId')
        so = SalesOrder.objects.filter(id=so_id, tenant=request.tenant).select_related('customer', 'warehouse').prefetch_related('items__product', 'items__variant').first()
        if so is None:
            raise AppBaseException('Sales order not found.', code='ORDER_NOT_FOUND', status_code=404)
        pack_id = request.data.get('packing_record_id') or request.data.get('packingRecordId')
        pack = PackingRecord.objects.filter(id=pack_id, sales_order=so).first() if pack_id else so.packing_records.first()

        dispatch = DispatchRecord.objects.create(
            tenant=request.tenant,
            dispatch_number=next_document_number(request.tenant, 'DSP'),
            shipment_number=next_document_number(request.tenant, 'SHP'),
            challan_number=next_document_number(request.tenant, 'DC'),
            sales_order=so,
            packing_record=pack,
            customer=so.customer,
            delivery_address=so.shipping_address,
            warehouse=so.warehouse,
            transporter_name=str(request.data.get('transporter_name') or request.data.get('transporterName') or ''),
            vehicle_number=str(request.data.get('vehicle_number') or request.data.get('vehicleNumber') or ''),
            tracking_reference=str(request.data.get('tracking_reference') or request.data.get('trackingReference') or ''),
            package_count=pack.package_count if pack else 1,
            status=DispatchRecord.Status.READY_FOR_DISPATCH,
            delivery_notes=str(request.data.get('delivery_notes') or request.data.get('deliveryNotes') or ''),
        )
        req_lines = request.data.get('items') or []
        req_map = {str(r.get('salesOrderItemId') or r.get('sales_order_item_id')): Decimal(str(r.get('quantity') or r.get('dispatchQuantity') or 0)) for r in req_lines}
        total_dsp = Decimal('0.000')
        for it in so.items.all():
            rem = max(Decimal('0.000'), it.quantity - it.dispatched_quantity)
            qty = min(rem, req_map[str(it.id)]) if req_map else rem
            if qty <= Decimal('0.000'):
                continue
            DispatchItem.objects.create(
                dispatch=dispatch, sales_order_item=it, product=it.product, variant=it.variant,
                product_name=it.product_name, sku=it.sku, unit_name=it.unit_name,
                ordered_quantity=it.quantity, packed_quantity=it.packed_quantity,
                previously_dispatched_quantity=it.dispatched_quantity, dispatch_quantity=qty,
                remaining_quantity=rem - qty,
            )
            total_dsp += qty
        if total_dsp == Decimal('0.000'):
            raise AppBaseException('No undispatched quantity remains on this sales order.', code='ZERO_DISPATCH', status_code=400)
        dispatch.total_dispatch_quantity = total_dsp
        dispatch.save(update_fields=['total_dispatch_quantity', 'updated_at'])
        so.status = SalesOrder.Status.READY_FOR_DISPATCH
        so.save(update_fields=['status', 'updated_at'])
        return Response(DispatchRecordSerializer(dispatch).data, status=status.HTTP_201_CREATED)


class DispatchActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('fulfilment.dispatch_orders',)

    @extend_schema(tags=['Fulfilment'], operation_id='tenants_fulfilment_dispatch_action', request=OpenApiTypes.OBJECT, responses={200: DispatchRecordSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, dispatch_id: str, action: str) -> Response:
        dispatch = (
            DispatchRecord.objects.select_for_update()
            .filter(id=dispatch_id, tenant=request.tenant)
            .select_related('sales_order', 'warehouse')
            .prefetch_related('items__sales_order_item__product', 'items__variant')
            .first()
        )
        if dispatch is None:
            raise AppBaseException('Dispatch record not found.', code='DISPATCH_NOT_FOUND', status_code=404)
        so = SalesOrder.objects.select_for_update().get(id=dispatch.sales_order_id)

        if action == 'dispatch':
            if not dispatch.stock_deducted:
                total_cogs_minor = 0
                for line in dispatch.items.all():
                    si = line.sales_order_item
                    if si.product.track_inventory:
                        _, _, line_cogs_minor = issue_physical_stock(
                            tenant=request.tenant,
                            product=line.product,
                            warehouse=dispatch.warehouse,
                            quantity=line.dispatch_quantity,
                            reference_number=dispatch.shipment_number,
                            movement_type=StockMovement.MovementType.STOCK_OUT,
                            from_reserved=True,
                            variant=line.variant,
                            performed_by=request.user,
                            performed_by_name=request.user.full_name or request.user.email,
                            notes=f'Dispatched on {so.order_number} ({dispatch.dispatch_number})',
                        )
                        total_cogs_minor += line_cogs_minor
                        si.reserved_quantity = max(Decimal('0.000'), si.reserved_quantity - line.dispatch_quantity)
                    si.dispatched_quantity += line.dispatch_quantity
                    si.save(update_fields=['reserved_quantity', 'dispatched_quantity', 'updated_at'])

                dispatch.stock_deducted = True
                dispatch.stock_deducted_at = timezone.now()
                dispatch.status = DispatchRecord.Status.DISPATCHED
                dispatch.save()

                from apps.finance.posting import post_dispatch_cogs_journal
                post_dispatch_cogs_journal(
                    dispatch,
                    total_cogs_minor,
                    request.user.full_name or request.user.email,
                    is_replacement=so.is_replacement_order,
                )
                from apps.automation.services import emit_domain_event
                emit_domain_event(
                    tenant=request.tenant,
                    event_type='order.dispatched',
                    entity_type='dispatch',
                    entity_id=dispatch.id,
                    entity_number=dispatch.shipment_number,
                    actor_user_id=str(request.user.id),
                    actor_name=request.user.full_name or request.user.email,
                    payload={
                        'customerId': str(dispatch.customer_id),
                        'salesOrderId': str(so.id),
                        'orderNumber': so.order_number,
                        'shipmentNumber': dispatch.shipment_number,
                        'trackingReference': dispatch.tracking_reference or dispatch.shipment_number,
                        'summary': f'Dispatched {dispatch.shipment_number} for order {so.order_number}.',
                    },
                )

                so.reserved_quantity = sum(i.reserved_quantity for i in so.items.all())
                so.dispatched_quantity = sum(i.dispatched_quantity for i in so.items.all())
                full = so.dispatched_quantity >= so.total_quantity
                so.status = SalesOrder.Status.DISPATCHED if full else SalesOrder.Status.PARTIALLY_DISPATCHED
                so.fulfilment_status = SalesOrder.FulfilmentStatus.DISPATCHED if full else SalesOrder.FulfilmentStatus.PARTIALLY_DISPATCHED
                _append_so_timeline(so, 'dispatched', 'Shipment Dispatched', request.user, f'Dispatched {dispatch.shipment_number}.')
                so.save()
        elif action == 'deliver':
            if not dispatch.stock_deducted:
                raise AppBaseException('Dispatch shipment before marking delivered.', code='NOT_DISPATCHED', status_code=400)
            dispatch.status = DispatchRecord.Status.DELIVERED
            dispatch.delivered_at = timezone.now()
            dispatch.save(update_fields=['status', 'delivered_at', 'updated_at'])
            so.status = SalesOrder.Status.DELIVERED
            so.fulfilment_status = SalesOrder.FulfilmentStatus.DELIVERED
            _append_so_timeline(so, 'delivered', 'Order Delivered', request.user, f'Delivered {dispatch.shipment_number}.')
            so.save()
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        dispatch = DispatchRecord.objects.filter(id=dispatch.id).select_related('sales_order', 'packing_record', 'customer', 'warehouse').prefetch_related('items__variant', 'invoices').get()
        return Response(DispatchRecordSerializer(dispatch).data, status=status.HTTP_200_OK)


class SalesInvoiceListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('sales.view',), 'POST': ('sales.manage_invoices',)}

    @extend_schema(
        tags=['Billing'],
        operation_id='tenants_billing_invoices_list',
        parameters=[OpenApiParameter('search', str, required=False), OpenApiParameter('status', str, required=False), OpenApiParameter('customerId', str, required=False), OpenApiParameter('page', int, required=False), OpenApiParameter('pageSize', int, required=False)],
        responses={200: SalesInvoiceSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = SalesInvoice.objects.filter(tenant=request.tenant).select_related('sales_order', 'dispatch', 'customer').prefetch_related('items__variant')
        search = (request.query_params.get('search') or '').strip()
        inv_status = (request.query_params.get('status') or 'all').strip()
        cust_id = (request.query_params.get('customerId') or 'all').strip()
        if search:
            qs = qs.filter(Q(invoice_number__icontains=search) | Q(sales_order__order_number__icontains=search) | Q(customer__name__icontains=search))
        if inv_status != 'all':
            qs = qs.filter(status=inv_status)
        if cust_id != 'all':
            qs = qs.filter(customer_id=cust_id)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(SalesInvoiceSerializer(page, many=True).data)

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_invoices_create', request=CreateSalesInvoiceSerializer, responses={201: SalesInvoiceSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateSalesInvoiceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            so = SalesOrder.objects.select_for_update().filter(id=data['sales_order_id'], tenant=request.tenant).select_related('customer', 'warehouse').first()
            if so is None:
                raise AppBaseException('Sales order not found.', code='ORDER_NOT_FOUND', status_code=404)
            if so.is_replacement_order:
                raise AppBaseException('Zero-dollar replacement orders cannot be billed as revenue invoices.', code='REPLACEMENT_NOT_BILLABLE', status_code=400)
            if so.status in (SalesOrder.Status.DRAFT, SalesOrder.Status.PENDING_APPROVAL, SalesOrder.Status.CANCELLED):
                raise AppBaseException('Only confirmed/fulfilled sales orders can generate invoices.', code='ORDER_NOT_INVOICEABLE', status_code=400)

            so_items_map = {it.id: it for it in SalesOrderItem.objects.select_for_update(of=('self',)).filter(sales_order=so).select_related('product', 'variant')}
            selected = []
            for req_line in data['items']:
                si = so_items_map.get(req_line['sales_order_item_id'])
                if si is None:
                    raise AppBaseException('Order item line not found.', code='ORDER_LINE_NOT_FOUND', status_code=404)
                qty = Decimal(str(req_line['quantity']))
                if qty == Decimal('0.000'):
                    continue
                rem = si.quantity - si.invoiced_quantity
                if qty > rem:
                    raise AppBaseException(f'{si.product_name}: cannot invoice {qty}; only {rem} un-invoiced unit(s) remain.', code='DUPLICATE_INVOICE_QTY', status_code=400)
                selected.append((si, qty))
            if not selected:
                raise AppBaseException('Select at least one un-invoiced item quantity.', code='ZERO_INVOICE_QTY', status_code=400)

            selected_qty = sum((q for _, q in selected), Decimal('0.000'))
            total_uninv_before = sum((it.quantity - it.invoiced_quantity for it in so_items_map.values()), Decimal('0.000'))
            prior_invs = list(SalesInvoice.objects.filter(sales_order=so).exclude(status=SalesInvoice.Status.CANCELLED).prefetch_related('items'))
            prior_ord_disc = sum((max(Decimal('0.00'), i.discount_total - sum((li.discount_amount for li in i.items.all()), Decimal('0.00'))) for i in prior_invs), Decimal('0.00'))
            prior_charges = sum((i.additional_charges for i in prior_invs), Decimal('0.00'))
            rem_disc = max(Decimal('0.00'), so.order_discount - prior_ord_disc)
            rem_charges = max(Decimal('0.00'), so.additional_charges - prior_charges)
            is_final = selected_qty >= total_uninv_before
            ratio = min(Decimal('1'), selected_qty / so.total_quantity) if so.total_quantity > Decimal('0.000') else Decimal('1')
            app_disc = rem_disc if is_final else min(rem_disc, (so.order_discount * ratio).quantize(Decimal('0.01')))
            app_charges = rem_charges if is_final else min(rem_charges, (so.additional_charges * ratio).quantize(Decimal('0.01')))

            place_state = (so.shipping_address or so.billing_address or {}).get('state', '') or request.tenant.state
            summary = calculate_gst_document(
                source_state=so.warehouse.state or request.tenant.state,
                place_of_supply_state=place_state,
                pricing_mode=so.pricing_mode,
                order_discount_amount=app_disc,
                additional_charges=app_charges,
                lines=[{'quantity': q, 'unit_price': si.unit_price, 'discount_percent': si.discount_percent, 'gst_rate': si.gst_rate} for si, q in selected],
            )
            if request.tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
                raise AppBaseException(f'Tenant registration "{request.tenant.tax_registration_type}" cannot charge GST.', code='TAX_REGIME_GST_DISALLOWED', status_code=400)

            dispatch = DispatchRecord.objects.filter(id=data['dispatch_id'], sales_order=so).first() if data.get('dispatch_id') else None
            issue_now = bool(data.get('issue_immediately', True))
            inv = SalesInvoice.objects.create(
                tenant=request.tenant,
                invoice_number=next_document_number(request.tenant, 'INV', data['invoice_date']),
                sales_order=so,
                dispatch=dispatch,
                customer=so.customer,
                billing_address=so.billing_address,
                shipping_address=so.shipping_address,
                place_of_supply_state=place_state,
                supply_type=summary.supply_type,
                pricing_mode=summary.pricing_mode,
                invoice_date=data['invoice_date'],
                due_date=data['due_date'],
                subtotal=summary.subtotal_gross,
                discount_total=summary.item_discount_total + summary.order_discount_amount,
                additional_charges=summary.additional_charges,
                taxable_value=summary.taxable_value,
                cgst_total=summary.cgst_total,
                sgst_total=summary.sgst_total,
                igst_total=summary.igst_total,
                round_off=summary.round_off,
                grand_total=summary.grand_total,
                paid_amount=Decimal('0.00'),
                credited_amount=Decimal('0.00'),
                outstanding_amount=summary.grand_total,
                status=SalesInvoice.Status.ISSUED if issue_now else SalesInvoice.Status.DRAFT,
                notes=data.get('notes', '').strip(),
                created_by_name=request.user.full_name or request.user.email,
                issued_at=timezone.now() if issue_now else None,
            )
            for idx, (si, qty) in enumerate(selected):
                c = summary.lines[idx]
                si.invoiced_quantity += qty
                si.save(update_fields=['invoiced_quantity', 'updated_at'])
                SalesInvoiceItem.objects.create(
                    invoice=inv, sales_order_item=si, product=si.product, variant=si.variant,
                    product_name=si.product_name, sku=si.sku, hsn_code=si.hsn_code, unit_name=si.unit_name,
                    quantity=qty, unit_price=si.unit_price, discount_amount=c.discount_amount,
                    taxable_value=c.taxable_value, gst_rate=si.gst_rate, cgst_amount=c.cgst_amount,
                    sgst_amount=c.sgst_amount, igst_amount=c.igst_amount, line_total=c.line_total,
                )
            so.invoiced_quantity = sum(it.invoiced_quantity for it in so_items_map.values())
            _append_so_timeline(so, 'invoiced', 'Invoice Issued' if issue_now else 'Draft Invoice Created', request.user, f'Generated {inv.invoice_number}.')
            so.save(update_fields=['invoiced_quantity', 'timeline', 'updated_at'])
            if issue_now:
                Customer.objects.filter(id=so.customer_id).update(outstanding_balance=F('outstanding_balance') + inv.grand_total)
            inv = SalesInvoice.objects.filter(id=inv.id).select_related('sales_order', 'dispatch', 'customer').prefetch_related('items__variant').get()
            if issue_now:
                from apps.finance.posting import post_sales_invoice_journal
                post_sales_invoice_journal(inv, request.user.full_name or request.user.email)
            return status.HTTP_201_CREATED, SalesInvoiceSerializer(inv).data

        st_code, payload = check_or_store_idempotency(tenant_id=request.tenant.id, endpoint='sales_invoice_create', key=idem_key, fn=_execute)
        return Response(payload, status=st_code)


class SalesInvoiceDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.view',)

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_invoices_retrieve', responses={200: SalesInvoiceSerializer})
    def get(self, request: Request, tenant_id: str, invoice_id: str) -> Response:
        inv = SalesInvoice.objects.filter(id=invoice_id, tenant=request.tenant).select_related('sales_order', 'dispatch', 'customer').prefetch_related('items__variant').first()
        if inv is None:
            raise AppBaseException('Sales invoice not found.', code='INVOICE_NOT_FOUND', status_code=404)
        return Response(SalesInvoiceSerializer(inv).data, status=status.HTTP_200_OK)


class SalesInvoiceActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.manage_invoices',)

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_invoice_action', request=OpenApiTypes.OBJECT, responses={200: SalesInvoiceSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, invoice_id: str, action: str) -> Response:
        inv = SalesInvoice.objects.select_for_update().filter(id=invoice_id, tenant=request.tenant).prefetch_related('items__sales_order_item').first()
        if inv is None:
            raise AppBaseException('Sales invoice not found.', code='INVOICE_NOT_FOUND', status_code=404)
        if action == 'issue':
            if inv.status != SalesInvoice.Status.DRAFT:
                raise AppBaseException('Only draft invoices can be issued.', code='INVALID_STATUS', status_code=400)
            inv.status = SalesInvoice.Status.ISSUED
            inv.issued_at = timezone.now()
            inv.save(update_fields=['status', 'issued_at', 'updated_at'])
            Customer.objects.filter(id=inv.customer_id).update(outstanding_balance=F('outstanding_balance') + inv.grand_total)
            from apps.finance.posting import post_sales_invoice_journal
            post_sales_invoice_journal(inv, request.user.full_name or request.user.email)
        elif action == 'cancel':
            if inv.status == SalesInvoice.Status.CANCELLED:
                raise AppBaseException('Invoice is already cancelled.', code='ALREADY_CANCELLED', status_code=409)
            if inv.paid_amount > Decimal('0.00') or inv.credited_amount > Decimal('0.00'):
                raise AppBaseException('Cannot cancel an invoice that already has payments or credit notes applied.', code='INVOICE_HAS_SETTLEMENTS', status_code=409)
            prev_out = inv.outstanding_amount
            was_issued = inv.status != SalesInvoice.Status.DRAFT
            inv.status = SalesInvoice.Status.CANCELLED
            inv.outstanding_amount = Decimal('0.00')
            inv.save(update_fields=['status', 'outstanding_amount', 'updated_at'])
            for it in inv.items.all():
                if it.sales_order_item:
                    it.sales_order_item.invoiced_quantity = max(Decimal('0.000'), it.sales_order_item.invoiced_quantity - it.quantity)
                    it.sales_order_item.save(update_fields=['invoiced_quantity', 'updated_at'])
            inv.sales_order.invoiced_quantity = sum(x.invoiced_quantity for x in inv.sales_order.items.all())
            inv.sales_order.save(update_fields=['invoiced_quantity', 'updated_at'])
            if was_issued and prev_out > Decimal('0.00'):
                Customer.objects.filter(id=inv.customer_id).update(outstanding_balance=F('outstanding_balance') - prev_out)
            if was_issued:
                from apps.finance.models import JournalEntry
                from apps.finance.posting import reverse_posted_journal
                orig_je = JournalEntry.objects.filter(
                    tenant=request.tenant,
                    source_event_type='sales_invoice',
                    source_event_id=str(inv.id),
                    status=JournalEntry.Status.POSTED,
                ).first()
                if orig_je is not None:
                    reverse_posted_journal(
                        journal=orig_je,
                        reversal_date=timezone.localdate(),
                        reason=f'Sales invoice {inv.invoice_number} cancelled',
                        actor_name=request.user.full_name or request.user.email,
                    )
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        inv = SalesInvoice.objects.filter(id=inv.id).select_related('sales_order', 'dispatch', 'customer').prefetch_related('items__variant').get()
        return Response(SalesInvoiceSerializer(inv).data, status=status.HTTP_200_OK)


class SalesInvoicePaymentView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.record_payments',)

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_invoice_payments_create', request=RecordPaymentInputSerializer, responses={201: PaymentRecordSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, invoice_id: str) -> Response:
        serializer = RecordPaymentInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            inv = SalesInvoice.objects.select_for_update().filter(id=invoice_id, tenant=request.tenant).select_related('customer').first()
            if inv is None:
                raise AppBaseException('Sales invoice not found.', code='INVOICE_NOT_FOUND', status_code=404)
            if inv.status in (SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED):
                raise AppBaseException(f'Cannot record payment against {inv.status} invoice.', code='INVOICE_NOT_PAYABLE', status_code=400)
            amt = data['amount']
            if amt > inv.outstanding_amount:
                raise AppBaseException(f'Payment ({amt}) exceeds invoice outstanding balance ({inv.outstanding_amount}).', code='OVERPAYMENT_DISALLOWED', status_code=400)

            pay = PaymentRecord.objects.create(
                tenant=request.tenant,
                payment_reference=(data.get('payment_reference') or '').strip() or next_document_number(request.tenant, 'RCP', data['payment_date']),
                direction=PaymentRecord.Direction.INBOUND_CUSTOMER,
                sales_invoice=inv,
                customer=inv.customer,
                document_number=inv.invoice_number,
                party_name=inv.customer.name,
                payment_date=data['payment_date'],
                amount=amt,
                payment_method=data['payment_method'],
                payment_account_id=data.get('payment_account_id'),
                notes=data.get('notes', '').strip(),
                idempotency_key=idem_key,
                recorded_by_name=request.user.full_name or request.user.email,
            )
            inv.paid_amount += amt
            inv.outstanding_amount -= amt
            inv.status = SalesInvoice.Status.PAID if inv.outstanding_amount == Decimal('0.00') else SalesInvoice.Status.PARTIALLY_PAID
            inv.save(update_fields=['paid_amount', 'outstanding_amount', 'status', 'updated_at'])
            Customer.objects.filter(id=inv.customer_id).update(outstanding_balance=F('outstanding_balance') - amt)
            from apps.finance.posting import post_payment_journal
            post_payment_journal(pay, request.user.full_name or request.user.email)
            return status.HTTP_201_CREATED, PaymentRecordSerializer(pay).data

        st_code, payload = check_or_store_idempotency(tenant_id=request.tenant.id, endpoint=f'inv_pay_{invoice_id}', key=idem_key, fn=_execute)
        return Response(payload, status=st_code)


class PurchaseBillPaymentView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('purchases.record_payments',)

    @extend_schema(tags=['Purchasing'], operation_id='tenants_purchasing_bill_payments_create', request=RecordPaymentInputSerializer, responses={201: PaymentRecordSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, bill_id: str) -> Response:
        serializer = RecordPaymentInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            bill = PurchaseBill.objects.select_for_update().filter(id=bill_id, tenant=request.tenant).select_related('supplier').first()
            if bill is None:
                raise AppBaseException('Purchase bill not found.', code='BILL_NOT_FOUND', status_code=404)
            if bill.status in (PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED):
                raise AppBaseException(f'Cannot record payment against {bill.status} bill.', code='BILL_NOT_PAYABLE', status_code=400)
            amt = data['amount']
            if amt > bill.outstanding_amount:
                raise AppBaseException(f'Payment ({amt}) exceeds bill outstanding balance ({bill.outstanding_amount}).', code='OVERPAYMENT_DISALLOWED', status_code=400)

            pay = PaymentRecord.objects.create(
                tenant=request.tenant,
                payment_reference=(data.get('payment_reference') or '').strip() or next_document_number(request.tenant, 'PAY', data['payment_date']),
                direction=PaymentRecord.Direction.OUTBOUND_SUPPLIER,
                purchase_bill=bill,
                supplier=bill.supplier,
                document_number=bill.bill_number,
                party_name=bill.supplier.name,
                payment_date=data['payment_date'],
                amount=amt,
                payment_method=data['payment_method'],
                payment_account_id=data.get('payment_account_id'),
                notes=data.get('notes', '').strip(),
                idempotency_key=idem_key,
                recorded_by_name=request.user.full_name or request.user.email,
            )
            bill.paid_amount += amt
            bill.outstanding_amount -= amt
            bill.status = PurchaseBill.Status.PAID if bill.outstanding_amount == Decimal('0.00') else PurchaseBill.Status.PARTIALLY_PAID
            bill.save(update_fields=['paid_amount', 'outstanding_amount', 'status', 'updated_at'])
            Supplier.objects.filter(id=bill.supplier_id).update(outstanding_balance=F('outstanding_balance') - amt)
            from apps.finance.posting import post_payment_journal
            post_payment_journal(pay, request.user.full_name or request.user.email)
            return status.HTTP_201_CREATED, PaymentRecordSerializer(pay).data

        st_code, payload = check_or_store_idempotency(tenant_id=request.tenant.id, endpoint=f'bill_pay_{bill_id}', key=idem_key, fn=_execute)
        return Response(payload, status=st_code)


class PaymentListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('sales.view', 'purchases.view', 'finance.view', 'finance.view_subledgers')
    pagination_class = None

    @extend_schema(tags=['Billing'], operation_id='tenants_billing_payments_list', responses={200: PaymentRecordSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        perms = getattr(request, 'tenant_permissions', set())
        can_all = request.membership.is_owner or 'finance.view' in perms or 'finance.view_subledgers' in perms
        can_sales = can_all or 'sales.view' in perms
        can_purch = can_all or 'purchases.view' in perms

        qs = PaymentRecord.objects.filter(tenant=request.tenant)
        if can_sales and not can_purch:
            qs = qs.filter(direction=PaymentRecord.Direction.INBOUND_CUSTOMER)
        elif can_purch and not can_sales:
            qs = qs.filter(direction=PaymentRecord.Direction.OUTBOUND_SUPPLIER)

        return Response(PaymentRecordSerializer(qs, many=True).data, status=status.HTTP_200_OK)
