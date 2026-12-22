from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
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
from apps.inventory.models import InventoryBatch, StockMovement
from apps.inventory.services import receive_stock, to_minor
from apps.suppliers.models import Supplier
from apps.tenancy.models import Tenant
from apps.warehouses.models import StorageLocation, Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.gst import calculate_gst_document, round_money_dec
from shared.utilities.pagination import StandardResultsSetPagination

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
from .serializers import (
    CreateGrnSerializer,
    CreatePurchaseBillSerializer,
    CreatePurchaseOrderSerializer,
    CreatePurchaseRequisitionSerializer,
    CreateSupplierQuotationSerializer,
    GoodsReceiptNoteSerializer,
    PurchaseBillSerializer,
    PurchaseOrderSerializer,
    PurchaseRequisitionSerializer,
    SupplierQuotationSerializer,
)


def _append_activity(doc, action: str, user, details: str) -> None:
    history = list(doc.activity_history or [])
    history.append(
        {
            'id': f'act-{timezone.now().timestamp():.6f}',
            'action': action,
            'actorName': user.full_name or user.email,
            'details': details,
            'createdAt': timezone.now().isoformat(),
        }
    )
    doc.activity_history = history


def _create_po_internal(*, tenant, user, data: dict) -> PurchaseOrder:
    supplier = Supplier.objects.filter(id=data['supplier_id'], tenant=tenant).first()
    wh = Warehouse.objects.filter(id=data['destination_warehouse_id'], tenant=tenant).first()
    if supplier is None or wh is None:
        raise AppBaseException('Valid supplier and destination warehouse are required.', code='INVALID_REFERENCE', status_code=400)

    req = (
        PurchaseRequisition.objects.filter(id=data['requisition_id'], tenant=tenant).first()
        if data.get('requisition_id')
        else None
    )
    quot = (
        SupplierQuotation.objects.filter(id=data['quotation_id'], tenant=tenant).first()
        if data.get('quotation_id')
        else None
    )

    gst_inputs = []
    resolved_lines = []
    total_qty = Decimal('0.000')
    for row in data['items']:
        prod = Product.objects.filter(id=row['product_id'], tenant=tenant).select_related('primary_unit').first()
        if prod is None:
            raise AppBaseException('Referenced product does not belong to tenant.', code='PRODUCT_NOT_FOUND', status_code=404)
        var = (
            ProductVariant.objects.filter(id=row['variant_id'], product=prod, tenant=tenant).first()
            if row.get('variant_id')
            else None
        )
        qty = Decimal(str(row['ordered_quantity']))
        total_qty += qty
        gst_inputs.append(
            {
                'quantity': qty,
                'unit_price': row['purchase_price'],
                'discount_percent': row.get('discount_percent', Decimal('0.00')),
                'gst_rate': row.get('gst_rate', prod.gst_rate),
            }
        )
        resolved_lines.append((prod, var, row))

    summary = calculate_gst_document(
        source_state=supplier.state,
        place_of_supply_state=wh.state or tenant.state,
        pricing_mode=data.get('pricing_mode', 'exclusive'),
        order_discount_amount=data.get('order_discount', Decimal('0.00')),
        additional_charges=data.get('additional_charges', Decimal('0.00')),
        lines=gst_inputs,
    )
    if tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
        raise AppBaseException(
            f'Tenant tax regime "{tenant.tax_registration_type}" cannot record GST input tax ({summary.tax_total}).',
            code='TAX_REGIME_GST_DISALLOWED',
            status_code=400,
        )

    po_status = (
        PurchaseOrder.Status.PENDING_APPROVAL
        if data.get('submit_for_approval', True)
        else PurchaseOrder.Status.DRAFT
    )
    po = PurchaseOrder.objects.create(
        tenant=tenant,
        po_number=next_document_number(tenant, 'PO'),
        supplier=supplier,
        destination_warehouse=wh,
        payment_terms=data.get('payment_terms') or supplier.payment_terms,
        expected_delivery_date=data['expected_delivery_date'],
        shipping_method=data.get('shipping_method', '').strip(),
        delivery_instructions=data.get('delivery_instructions', '').strip(),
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
        total_ordered_quantity=total_qty,
        total_received_quantity=Decimal('0.000'),
        status=po_status,
        requisition=req,
        quotation=quot,
        reference_number=data.get('reference_number', '').strip(),
        notes=data.get('notes', '').strip(),
        terms_and_conditions=data.get('terms_and_conditions', '').strip(),
        created_by_name=user.full_name or user.email,
    )
    for idx, (prod, var, row) in enumerate(resolved_lines):
        calc = summary.lines[idx]
        PurchaseOrderItem.objects.create(
            purchase_order=po,
            product=prod,
            variant=var,
            product_name=prod.name,
            sku=var.sku if var else prod.sku,
            hsn_code=row.get('hsn_code', ''),
            supplier_product_code=row.get('supplier_product_code', ''),
            unit_name=prod.primary_unit.name,
            ordered_quantity=row['ordered_quantity'],
            purchase_price=row['purchase_price'],
            discount_percent=row.get('discount_percent', Decimal('0.00')),
            gst_rate=row.get('gst_rate', prod.gst_rate),
            taxable_value=calc.taxable_value,
            cgst_amount=calc.cgst_amount,
            sgst_amount=calc.sgst_amount,
            igst_amount=calc.igst_amount,
            line_total=calc.line_total,
        )

    _append_activity(po, 'Created Purchase Order', user, f'Created {po.po_number} for {supplier.name}.')
    po.save(update_fields=['activity_history', 'updated_at'])

    if req is not None:
        req.status = PurchaseRequisition.Status.CONVERTED_TO_PO
        req.converted_purchase_order_id = po.id
        req.converted_purchase_order_number = po.po_number
        _append_activity(req, 'Converted to PO', user, f'Generated {po.po_number}.')
        req.save(update_fields=['status', 'converted_purchase_order_id', 'converted_purchase_order_number', 'activity_history', 'updated_at'])
    if quot is not None:
        quot.converted_purchase_order_id = po.id
        quot.converted_purchase_order_number = po.po_number
        quot.save(update_fields=['converted_purchase_order_id', 'converted_purchase_order_number', 'updated_at'])

    return (
        PurchaseOrder.objects.filter(id=po.id)
        .select_related('supplier', 'destination_warehouse', 'requisition', 'quotation')
        .prefetch_related('items__variant')
        .get()
    )


class PurchaseDashboardView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('purchases.view',)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_dashboard_retrieve',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        orders = list(PurchaseOrder.objects.filter(tenant=request.tenant).select_related('supplier').prefetch_related('items'))
        non_cancelled = [o for o in orders if o.status != PurchaseOrder.Status.CANCELLED]
        total_val = sum((o.grand_total for o in non_cancelled), Decimal('0.00'))

        status_counts: dict[str, tuple[int, Decimal]] = {}
        supplier_agg: dict[str, dict] = {}
        product_agg: dict[str, dict] = {}
        monthly_agg: dict[str, Decimal] = {}

        for o in orders:
            cnt, val = status_counts.get(o.status, (0, Decimal('0.00')))
            status_counts[o.status] = (cnt + 1, val + o.grand_total)
            if o.status == PurchaseOrder.Status.CANCELLED:
                continue
            sup_entry = supplier_agg.setdefault(
                str(o.supplier_id),
                {'supplierId': str(o.supplier_id), 'supplierName': o.supplier.name, 'orderCount': 0, 'totalValue': Decimal('0.00')},
            )
            sup_entry['orderCount'] += 1
            sup_entry['totalValue'] += o.grand_total

            month_key = o.order_date.strftime('%Y-%m')
            monthly_agg[month_key] = monthly_agg.get(month_key, Decimal('0.00')) + o.grand_total

            for item in o.items.all():
                prod_entry = product_agg.setdefault(
                    str(item.product_id),
                    {'productId': str(item.product_id), 'productName': item.product_name, 'sku': item.sku, 'totalQuantity': Decimal('0.000'), 'totalSpend': Decimal('0.00')},
                )
                prod_entry['totalQuantity'] += item.ordered_quantity
                prod_entry['totalSpend'] += item.line_total

        return Response(
            {
                'total_orders': len(orders),
                'draft_orders': sum(1 for o in orders if o.status == PurchaseOrder.Status.DRAFT),
                'pending_approvals': sum(1 for o in orders if o.status == PurchaseOrder.Status.PENDING_APPROVAL),
                'awaiting_delivery': sum(
                    1 for o in orders if o.status in (PurchaseOrder.Status.APPROVED, PurchaseOrder.Status.SENT_TO_SUPPLIER, PurchaseOrder.Status.CONFIRMED)
                ),
                'partially_received_orders': sum(1 for o in orders if o.status == PurchaseOrder.Status.PARTIALLY_RECEIVED),
                'completed_orders': sum(1 for o in orders if o.status in (PurchaseOrder.Status.FULLY_RECEIVED, PurchaseOrder.Status.CLOSED)),
                'total_purchase_value': float(total_val),
                'open_requisitions_count': PurchaseRequisition.objects.filter(
                    tenant=request.tenant,
                    status__in=(PurchaseRequisition.Status.DRAFT, PurchaseRequisition.Status.PENDING_APPROVAL, PurchaseRequisition.Status.APPROVED),
                ).count(),
                'status_distribution': [
                    {'status': st, 'label': st.replace('_', ' ').title(), 'count': c, 'value': float(v)}
                    for st, (c, v) in status_counts.items()
                ],
                'purchases_by_supplier': [
                    {**v, 'totalValue': float(v['totalValue'])}
                    for v in sorted(supplier_agg.values(), key=lambda x: x['totalValue'], reverse=True)[:8]
                ],
                'top_purchased_products': [
                    {'productId': v['productId'], 'productName': v['productName'], 'sku': v['sku'], 'totalQuantity': float(v['totalQuantity']), 'totalSpend': float(v['totalSpend'])}
                    for v in sorted(product_agg.values(), key=lambda x: x['totalSpend'], reverse=True)[:8]
                ],
                'monthly_spend': [{'month': m, 'value': float(v)} for m, v in sorted(monthly_agg.items())],
            },
            status=status.HTTP_200_OK,
        )


class PurchaseRequisitionListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'POST': ('purchases.create_requisition',)}

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_requisitions_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: PurchaseRequisitionSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            PurchaseRequisition.objects.filter(tenant=request.tenant)
            .select_related('required_warehouse')
            .prefetch_related('items__preferred_supplier', 'comments')
        )
        search = (request.query_params.get('search') or '').strip()
        req_status = (request.query_params.get('status') or 'all').strip()
        if search:
            qs = qs.filter(Q(requisition_number__icontains=search) | Q(reason__icontains=search) | Q(requested_by_name__icontains=search))
        if req_status != 'all':
            qs = qs.filter(status=req_status)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(PurchaseRequisitionSerializer(page, many=True).data)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_requisitions_create',
        request=CreatePurchaseRequisitionSerializer,
        responses={201: PurchaseRequisitionSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreatePurchaseRequisitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        wh = Warehouse.objects.filter(id=data['required_warehouse_id'], tenant=request.tenant).first()
        if wh is None:
            raise AppBaseException('Required warehouse not found.', code='WAREHOUSE_NOT_FOUND', status_code=404)

        req_status = (
            PurchaseRequisition.Status.PENDING_APPROVAL
            if data.get('submit_for_approval', True)
            else PurchaseRequisition.Status.DRAFT
        )
        req = PurchaseRequisition.objects.create(
            tenant=request.tenant,
            requisition_number=next_document_number(request.tenant, 'PR'),
            requested_by_user=request.user,
            requested_by_name=request.user.full_name or request.user.email,
            required_warehouse=wh,
            required_date=data['required_date'],
            priority=data['priority'],
            reason=data['reason'].strip(),
            notes=data.get('notes', '').strip(),
            status=req_status,
        )
        for row in data['items']:
            prod = Product.objects.filter(id=row['product_id'], tenant=request.tenant).select_related('primary_unit', 'preferred_supplier').first()
            if prod is None:
                raise AppBaseException('Referenced product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
            pref_sup = (
                Supplier.objects.filter(id=row['preferred_supplier_id'], tenant=request.tenant).first()
                if row.get('preferred_supplier_id')
                else prod.preferred_supplier
            )
            RequisitionItem.objects.create(
                requisition=req,
                product=prod,
                product_name=prod.name,
                sku=prod.sku,
                unit_name=prod.primary_unit.name,
                requested_quantity=row['requested_quantity'],
                estimated_unit_cost=prod.purchase_price,
                preferred_supplier=pref_sup,
            )

        _append_activity(req, 'Requisition Created', request.user, f'Raised {req.requisition_number} ({req.status}).')
        req.save(update_fields=['activity_history', 'updated_at'])
        return Response(PurchaseRequisitionSerializer(req).data, status=status.HTTP_201_CREATED)


class PurchaseRequisitionActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        if action in ('approve', 'reject'):
            self.required_permissions = ('purchases.approve_requisition',)
        elif action == 'convert-to-po':
            self.required_permissions = ('purchases.create_order',)
        else:
            self.required_permissions = ('purchases.create_requisition',)
        return super().get_permissions()

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_requisition_action',
        request=OpenApiTypes.OBJECT,
        responses={200: PurchaseRequisitionSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, requisition_id: str, action: str) -> Response:
        req = (
            PurchaseRequisition.objects.select_for_update()
            .filter(id=requisition_id, tenant=request.tenant)
            .prefetch_related('items')
            .first()
        )
        if req is None:
            raise AppBaseException('Purchase requisition not found.', code='REQUISITION_NOT_FOUND', status_code=404)

        if action == 'submit':
            if req.status != PurchaseRequisition.Status.DRAFT:
                raise AppBaseException('Only draft requisitions can be submitted.', code='INVALID_STATUS', status_code=400)
            req.status = PurchaseRequisition.Status.PENDING_APPROVAL
            _append_activity(req, 'Submitted', request.user, 'Submitted for approval.')
            req.save()
        elif action == 'approve':
            if req.status != PurchaseRequisition.Status.PENDING_APPROVAL:
                raise AppBaseException('Only pending requisitions can be approved.', code='INVALID_STATUS', status_code=400)
            req.status = PurchaseRequisition.Status.APPROVED
            req.approved_by_name = request.user.full_name or request.user.email
            req.approved_at = timezone.now()
            _append_activity(req, 'Approved', request.user, 'Approved requisition.')
            req.save()
        elif action == 'reject':
            if req.status != PurchaseRequisition.Status.PENDING_APPROVAL:
                raise AppBaseException('Only pending requisitions can be rejected.', code='INVALID_STATUS', status_code=400)
            req.status = PurchaseRequisition.Status.REJECTED
            req.rejection_reason = str(request.data.get('reason') or '').strip()
            _append_activity(req, 'Rejected', request.user, req.rejection_reason or 'Rejected requisition.')
            req.save()
        elif action == 'cancel':
            if req.status == PurchaseRequisition.Status.CONVERTED_TO_PO:
                raise AppBaseException('Converted requisitions cannot be cancelled.', code='INVALID_STATUS', status_code=400)
            req.status = PurchaseRequisition.Status.CANCELLED
            _append_activity(req, 'Cancelled', request.user, 'Cancelled requisition.')
            req.save()
        elif action == 'comments':
            msg = str(request.data.get('message') or '').strip()
            if not msg:
                raise AppBaseException('Comment message is required.', code='MESSAGE_REQUIRED', status_code=400)
            RequisitionComment.objects.create(
                requisition=req,
                author_name=request.user.full_name or request.user.email,
                author_role=request.membership.role.name,
                message=msg,
            )
        elif action == 'convert-to-po':
            if req.status != PurchaseRequisition.Status.APPROVED:
                raise AppBaseException('Only approved requisitions can be converted to POs.', code='INVALID_STATUS', status_code=400)
            supplier_id = request.data.get('supplier_id') or request.data.get('supplierId')
            if not supplier_id:
                first_pref = next((i.preferred_supplier_id for i in req.items.all() if i.preferred_supplier_id), None)
                supplier_id = first_pref
            if not supplier_id:
                raise AppBaseException('Supplier is required to convert requisition into PO.', code='SUPPLIER_REQUIRED', status_code=400)
            sup = Supplier.objects.filter(id=supplier_id, tenant=request.tenant).first()
            if sup is None:
                raise AppBaseException('Supplier not found.', code='SUPPLIER_NOT_FOUND', status_code=404)
            po = _create_po_internal(
                tenant=request.tenant,
                user=request.user,
                data={
                    'supplier_id': sup.id,
                    'destination_warehouse_id': req.required_warehouse_id,
                    'expected_delivery_date': request.data.get('expected_delivery_date')
                    or request.data.get('expectedDeliveryDate')
                    or (timezone.localdate() + timedelta(days=5)),
                    'payment_terms': request.data.get('payment_terms') or request.data.get('paymentTerms') or sup.payment_terms,
                    'requisition_id': req.id,
                    'submit_for_approval': True,
                    'items': [
                        {
                            'product_id': it.product_id,
                            'ordered_quantity': it.requested_quantity,
                            'purchase_price': it.estimated_unit_cost,
                            'discount_percent': Decimal('0.00'),
                            'gst_rate': it.product.gst_rate,
                        }
                        for it in req.items.select_related('product').all()
                    ],
                },
            )
            return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)
        else:
            raise AppBaseException(f'Unsupported requisition action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        return Response(PurchaseRequisitionSerializer(req).data, status=status.HTTP_200_OK)


class SupplierQuotationListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'POST': ('purchases.manage_quotations',)}
    pagination_class = None

    @extend_schema(tags=['Purchasing'], operation_id='tenants_purchasing_quotations_list', responses={200: SupplierQuotationSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = SupplierQuotation.objects.filter(tenant=request.tenant).select_related('supplier', 'requisition').prefetch_related('items')
        return Response(SupplierQuotationSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_quotations_create',
        request=CreateSupplierQuotationSerializer,
        responses={201: SupplierQuotationSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateSupplierQuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        supplier = Supplier.objects.filter(id=data['supplier_id'], tenant=request.tenant).first()
        if supplier is None:
            raise AppBaseException('Supplier not found.', code='SUPPLIER_NOT_FOUND', status_code=404)
        req = (
            PurchaseRequisition.objects.filter(id=data['requisition_id'], tenant=request.tenant).first()
            if data.get('requisition_id')
            else None
        )
        quot = SupplierQuotation.objects.create(
            tenant=request.tenant,
            quotation_number=next_document_number(request.tenant, 'SQ'),
            supplier=supplier,
            supplier_gstin=supplier.gstin,
            payment_terms=data['payment_terms'],
            quote_date=data['quote_date'],
            valid_until=data['valid_until'],
            delivery_lead_time_days=data['delivery_lead_time_days'],
            status=data['status'],
            requisition=req,
            notes=data.get('notes', '').strip(),
        )
        for row in data['items']:
            prod = Product.objects.filter(id=row['product_id'], tenant=request.tenant).select_related('primary_unit').first()
            if prod is None:
                raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)
            SupplierQuotationItem.objects.create(
                quotation=quot,
                product=prod,
                product_name=prod.name,
                sku=prod.sku,
                supplier_product_code=row.get('supplier_product_code', ''),
                unit_name=prod.primary_unit.name,
                quoted_unit_price=row['quoted_unit_price'],
                gst_rate=row['gst_rate'],
                min_order_quantity=row['min_order_quantity'],
                lead_time_days=row['lead_time_days'],
            )
        return Response(SupplierQuotationSerializer(quot).data, status=status.HTTP_201_CREATED)


class SupplierQuotationActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('purchases.manage_quotations',)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_quotation_action',
        request=OpenApiTypes.OBJECT,
        responses={200: SupplierQuotationSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, quotation_id: str, action: str) -> Response:
        quot = SupplierQuotation.objects.select_for_update().filter(id=quotation_id, tenant=request.tenant).prefetch_related('items').first()
        if quot is None:
            raise AppBaseException('Supplier quotation not found.', code='QUOTATION_NOT_FOUND', status_code=404)
        if action == 'accept':
            quot.status = SupplierQuotation.Status.ACCEPTED
            quot.save(update_fields=['status', 'updated_at'])
        elif action == 'reject':
            quot.status = SupplierQuotation.Status.REJECTED
            quot.save(update_fields=['status', 'updated_at'])
        elif action == 'convert-to-po':
            wh_id = request.data.get('warehouse_id') or request.data.get('destinationWarehouseId')
            wh = (
                Warehouse.objects.filter(id=wh_id, tenant=request.tenant).first()
                if wh_id
                else Warehouse.objects.filter(tenant=request.tenant).order_by('-is_default').first()
            )
            if wh is None:
                raise AppBaseException('Destination warehouse is required.', code='WAREHOUSE_NOT_FOUND', status_code=400)
            quot.status = SupplierQuotation.Status.ACCEPTED
            quot.save(update_fields=['status', 'updated_at'])
            po = _create_po_internal(
                tenant=request.tenant,
                user=request.user,
                data={
                    'supplier_id': quot.supplier_id,
                    'destination_warehouse_id': wh.id,
                    'expected_delivery_date': timezone.localdate() + timedelta(days=quot.delivery_lead_time_days),
                    'payment_terms': quot.payment_terms,
                    'quotation_id': quot.id,
                    'requisition_id': quot.requisition_id,
                    'submit_for_approval': True,
                    'items': [
                        {
                            'product_id': it.product_id,
                            'supplier_product_code': it.supplier_product_code,
                            'ordered_quantity': max(Decimal('1.000'), it.min_order_quantity),
                            'purchase_price': it.quoted_unit_price,
                            'discount_percent': Decimal('0.00'),
                            'gst_rate': it.gst_rate,
                        }
                        for it in quot.items.all()
                    ],
                },
            )
            return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        return Response(SupplierQuotationSerializer(quot).data, status=status.HTTP_200_OK)


class PurchaseOrderListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'POST': ('purchases.create_order',)}

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_orders_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('supplierId', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: PurchaseOrderSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            PurchaseOrder.objects.filter(tenant=request.tenant)
            .select_related('supplier', 'destination_warehouse', 'requisition', 'quotation')
            .prefetch_related('items__variant')
        )
        search = (request.query_params.get('search') or '').strip()
        po_status = (request.query_params.get('status') or 'all').strip()
        sup_id = (request.query_params.get('supplierId') or 'all').strip()
        if search:
            qs = qs.filter(Q(po_number__icontains=search) | Q(supplier__name__icontains=search) | Q(reference_number__icontains=search))
        if po_status != 'all':
            qs = qs.filter(status=po_status)
        if sup_id != 'all':
            qs = qs.filter(supplier_id=sup_id)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(PurchaseOrderSerializer(page, many=True).data)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_orders_create',
        request=CreatePurchaseOrderSerializer,
        responses={201: PurchaseOrderSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreatePurchaseOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        po = _create_po_internal(tenant=request.tenant, user=request.user, data=data)
        return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)


class PurchaseOrderDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'PATCH': ('purchases.create_order',)}

    def _get_po(self, tenant, po_id: str) -> PurchaseOrder:
        po = (
            PurchaseOrder.objects.filter(id=po_id, tenant=tenant)
            .select_related('supplier', 'destination_warehouse', 'requisition', 'quotation')
            .prefetch_related('items__variant')
            .first()
        )
        if po is None:
            raise AppBaseException('Purchase order not found.', code='PO_NOT_FOUND', status_code=404)
        return po

    @extend_schema(tags=['Purchasing'], operation_id='tenants_purchasing_orders_retrieve', responses={200: PurchaseOrderSerializer})
    def get(self, request: Request, tenant_id: str, po_id: str) -> Response:
        return Response(PurchaseOrderSerializer(self._get_po(request.tenant, po_id)).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_orders_partial_update',
        request=CreatePurchaseOrderSerializer,
        responses={200: PurchaseOrderSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, po_id: str) -> Response:
        po = self._get_po(request.tenant, po_id)
        if po.status not in (PurchaseOrder.Status.DRAFT, PurchaseOrder.Status.PENDING_APPROVAL):
            raise AppBaseException('Only draft or pending POs can be modified.', code='PO_LOCKED', status_code=400)
        for field in ('expected_delivery_date', 'payment_terms', 'shipping_method', 'delivery_instructions', 'notes', 'terms_and_conditions'):
            camel = ''.join([field.split('_')[0]] + [w.capitalize() for w in field.split('_')[1:]])
            if field in request.data or camel in request.data:
                setattr(po, field, request.data.get(field, request.data.get(camel)))
        _append_activity(po, 'Updated Purchase Order', request.user, 'Modified PO header terms.')
        po.save()
        return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_200_OK)


class PurchaseOrderActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        if action in ('approve', 'reject', 'cancel'):
            self.required_permissions = ('purchases.approve_order',)
        elif action in ('send', 'confirm', 'update-delivery-date'):
            self.required_permissions = ('purchases.send_order',)
        else:
            self.required_permissions = ('purchases.create_order',)
        return super().get_permissions()

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_order_action',
        request=OpenApiTypes.OBJECT,
        responses={200: PurchaseOrderSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, po_id: str, action: str) -> Response:
        po = PurchaseOrder.objects.select_for_update().filter(id=po_id, tenant=request.tenant).first()
        if po is None:
            raise AppBaseException('Purchase order not found.', code='PO_NOT_FOUND', status_code=404)

        if action == 'submit':
            if po.status != PurchaseOrder.Status.DRAFT:
                raise AppBaseException('Only draft POs can be submitted.', code='INVALID_PO_TRANSITION', status_code=400)
            po.status = PurchaseOrder.Status.PENDING_APPROVAL
            _append_activity(po, 'Submitted PO', request.user, 'Submitted PO for approval.')
        elif action == 'approve':
            if po.status != PurchaseOrder.Status.PENDING_APPROVAL:
                raise AppBaseException('Only pending POs can be approved.', code='INVALID_PO_TRANSITION', status_code=400)
            po.status = PurchaseOrder.Status.APPROVED
            po.approved_by_name = request.user.full_name or request.user.email
            po.approved_at = timezone.now()
            _append_activity(po, 'Approved PO', request.user, 'Approved purchase order.')
        elif action == 'reject':
            if po.status != PurchaseOrder.Status.PENDING_APPROVAL:
                raise AppBaseException('Only pending POs can be rejected.', code='INVALID_PO_TRANSITION', status_code=400)
            po.status = PurchaseOrder.Status.CANCELLED
            _append_activity(po, 'Rejected PO', request.user, str(request.data.get('reason') or 'Rejected.'))
        elif action == 'send':
            if po.status != PurchaseOrder.Status.APPROVED:
                raise AppBaseException('Only approved POs can be sent to supplier.', code='INVALID_PO_TRANSITION', status_code=400)
            po.status = PurchaseOrder.Status.SENT_TO_SUPPLIER
            _append_activity(po, 'Sent to Supplier', request.user, f'Sent to {po.supplier.name}.')
        elif action == 'confirm':
            if po.status not in (PurchaseOrder.Status.APPROVED, PurchaseOrder.Status.SENT_TO_SUPPLIER):
                raise AppBaseException('Only approved or sent POs can be supplier-confirmed.', code='INVALID_PO_TRANSITION', status_code=400)
            po.status = PurchaseOrder.Status.CONFIRMED
            po.supplier_confirmed_at = timezone.now()
            _append_activity(po, 'Supplier Confirmed', request.user, 'Confirmed by supplier.')
        elif action == 'update-delivery-date':
            next_date = request.data.get('expected_delivery_date') or request.data.get('expectedDeliveryDate')
            if not next_date:
                raise AppBaseException('expectedDeliveryDate is required.', code='VALIDATION_ERROR', status_code=400)
            po.expected_delivery_date = next_date
            _append_activity(po, 'Updated Delivery Date', request.user, f'Updated ETA to {next_date}.')
        elif action == 'cancel':
            if po.total_received_quantity > Decimal('0.000'):
                raise AppBaseException('Partially or fully received POs cannot be cancelled.', code='PO_HAS_GRN', status_code=400)
            po.status = PurchaseOrder.Status.CANCELLED
            _append_activity(po, 'Cancelled PO', request.user, str(request.data.get('reason') or 'Cancelled.'))
        else:
            raise AppBaseException(f'Unsupported PO action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)

        po.save()
        po = PurchaseOrder.objects.filter(id=po.id).select_related('supplier', 'destination_warehouse', 'requisition', 'quotation').prefetch_related('items__variant').get()
        return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_200_OK)


class GoodsReceiptListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'POST': ('purchases.receive_goods',)}

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_grns_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('purchaseOrderId', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: GoodsReceiptNoteSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = GoodsReceiptNote.objects.filter(tenant=request.tenant).select_related('purchase_order', 'supplier', 'warehouse').prefetch_related('items__variant', 'items__storage_location')
        search = (request.query_params.get('search') or '').strip()
        po_id = (request.query_params.get('purchaseOrderId') or 'all').strip()
        if search:
            qs = qs.filter(Q(grn_number__icontains=search) | Q(purchase_order__po_number__icontains=search) | Q(supplier__name__icontains=search))
        if po_id != 'all':
            qs = qs.filter(purchase_order_id=po_id)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(GoodsReceiptNoteSerializer(page, many=True).data)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_grns_create',
        request=CreateGrnSerializer,
        responses={201: GoodsReceiptNoteSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateGrnSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            po = (
                PurchaseOrder.objects.select_for_update()
                .filter(id=data['purchase_order_id'], tenant=request.tenant)
                .select_related('supplier', 'destination_warehouse')
                .first()
            )
            if po is None:
                raise AppBaseException('Purchase order not found.', code='PO_NOT_FOUND', status_code=404)
            if po.status not in (
                PurchaseOrder.Status.APPROVED,
                PurchaseOrder.Status.SENT_TO_SUPPLIER,
                PurchaseOrder.Status.CONFIRMED,
                PurchaseOrder.Status.PARTIALLY_RECEIVED,
            ):
                raise AppBaseException(
                    f'Purchase order in status "{po.status}" cannot receive goods.',
                    code='PO_NOT_RECEIVABLE',
                    status_code=400,
                )

            po_items_by_id = {
                it.id: it
                for it in PurchaseOrderItem.objects.select_for_update(of=('self',))
                .filter(purchase_order=po)
                .select_related('product', 'variant')
            }

            grn_number = next_document_number(request.tenant, 'GRN', data['received_date'])
            grn = GoodsReceiptNote.objects.create(
                tenant=request.tenant,
                grn_number=grn_number,
                purchase_order=po,
                supplier=po.supplier,
                warehouse=po.destination_warehouse,
                received_date=data['received_date'],
                received_by_name=request.user.full_name or request.user.email,
                notes=data.get('notes', '').strip(),
            )

            total_acc = Decimal('0.000')
            total_rej = Decimal('0.000')

            for line in data['items']:
                po_item = po_items_by_id.get(line['po_item_id'])
                if po_item is None:
                    raise AppBaseException('PO line item not found.', code='PO_ITEM_NOT_FOUND', status_code=404)

                rec_qty = line['received_quantity']
                acc_qty = line['accepted_quantity']
                rej_qty = line['rejected_quantity']
                if acc_qty + rej_qty != rec_qty:
                    raise AppBaseException(
                        f'{po_item.sku}: accepted ({acc_qty}) + rejected ({rej_qty}) must equal received ({rec_qty}).',
                        code='INVALID_GRN_QUANTITIES',
                        status_code=400,
                    )
                remaining = po_item.ordered_quantity - po_item.received_quantity
                if acc_qty > remaining:
                    raise AppBaseException(
                        f'{po_item.sku}: accepted ({acc_qty}) exceeds remaining receivable ({remaining}).',
                        code='OVER_RECEIPT_DISALLOWED',
                        status_code=400,
                    )
                if rec_qty == Decimal('0.000'):
                    continue

                loc = (
                    StorageLocation.objects.filter(
                        id=line['storage_location_id'],
                        warehouse=po.destination_warehouse,
                        tenant=request.tenant,
                    ).first()
                    if line.get('storage_location_id')
                    else None
                )
                unit_cost = round_money_dec(
                    po_item.purchase_price * (Decimal('1') - po_item.discount_percent / Decimal('100'))
                )
                GrnItem.objects.create(
                    grn=grn,
                    po_item=po_item,
                    product=po_item.product,
                    variant=po_item.variant,
                    product_name=po_item.product_name,
                    sku=po_item.sku,
                    unit_name=po_item.unit_name,
                    ordered_quantity=po_item.ordered_quantity,
                    previously_received_quantity=po_item.received_quantity,
                    received_quantity=rec_qty,
                    accepted_quantity=acc_qty,
                    rejected_quantity=rej_qty,
                    storage_location=loc,
                    batch_number=line.get('batch_number', '').strip().upper(),
                    expiry_date=line.get('expiry_date'),
                    unit_cost=unit_cost,
                    rejection_reason=line.get('rejection_reason', '').strip(),
                )

                if acc_qty > Decimal('0.000'):
                    receive_stock(
                        tenant=request.tenant,
                        product=po_item.product,
                        warehouse=po.destination_warehouse,
                        quantity=acc_qty,
                        unit_cost_minor=to_minor(unit_cost),
                        reference_number=grn.grn_number,
                        movement_type=StockMovement.MovementType.STOCK_IN,
                        variant=po_item.variant,
                        location=loc,
                        performed_by=request.user,
                        performed_by_name=request.user.full_name or request.user.email,
                        notes=f'Received on {po.po_number} via {grn.grn_number}',
                    )
                    batch_num = line.get('batch_number', '').strip().upper()
                    if batch_num:
                        batch, _ = InventoryBatch.objects.get_or_create(
                            tenant=request.tenant,
                            product=po_item.product,
                            warehouse=po.destination_warehouse,
                            batch_number=batch_num,
                            defaults={
                                'location': loc,
                                'expiry_date': line.get('expiry_date'),
                                'quantity': Decimal('0.000'),
                                'supplier': po.supplier,
                                'allocation_strategy': InventoryBatch.AllocationStrategy.FEFO,
                            },
                        )
                        batch.quantity += acc_qty
                        if line.get('expiry_date'):
                            batch.expiry_date = line['expiry_date']
                        batch.save()

                po_item.received_quantity += acc_qty
                po_item.rejected_quantity += rej_qty
                po_item.save(update_fields=['received_quantity', 'rejected_quantity', 'updated_at'])
                total_acc += acc_qty
                total_rej += rej_qty

            if total_acc == Decimal('0.000') and total_rej == Decimal('0.000'):
                raise AppBaseException('GRN must contain at least one non-zero line.', code='ZERO_GRN', status_code=400)

            grn.total_accepted_quantity = total_acc
            grn.total_rejected_quantity = total_rej
            grn.save(update_fields=['total_accepted_quantity', 'total_rejected_quantity', 'updated_at'])

            po.total_received_quantity = sum(it.received_quantity for it in po_items_by_id.values())
            if po.total_received_quantity >= po.total_ordered_quantity:
                po.status = PurchaseOrder.Status.FULLY_RECEIVED
            else:
                po.status = PurchaseOrder.Status.PARTIALLY_RECEIVED
            _append_activity(po, 'Goods Received', request.user, f'Posted {grn.grn_number} (+{total_acc} accepted).')
            po.save(update_fields=['total_received_quantity', 'status', 'activity_history', 'updated_at'])

            refreshed = GoodsReceiptNote.objects.filter(id=grn.id).select_related('purchase_order', 'supplier', 'warehouse').prefetch_related('items__variant', 'items__storage_location').get()
            from apps.finance.posting import post_grn_journal
            post_grn_journal(refreshed, request.user.full_name or request.user.email)
            from apps.automation.services import emit_domain_event
            emit_domain_event(
                tenant=request.tenant,
                event_type='grn.completed',
                entity_type='grn',
                entity_id=refreshed.id,
                entity_number=refreshed.grn_number,
                actor_user_id=str(request.user.id),
                actor_name=request.user.full_name or request.user.email,
                payload={
                    'supplierId': str(refreshed.supplier_id),
                    'supplierName': refreshed.supplier.name,
                    'poNumber': refreshed.purchase_order.po_number,
                    'acceptedQuantity': float(refreshed.total_accepted_quantity),
                    'summary': f'Received GRN {refreshed.grn_number} against {refreshed.purchase_order.po_number} (+{refreshed.total_accepted_quantity} accepted).',
                },
            )
            return status.HTTP_201_CREATED, GoodsReceiptNoteSerializer(refreshed).data

        st_code, payload = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint='purchasing_grn_create',
            key=idem_key,
            fn=_execute,
        )
        return Response(payload, status=st_code)


class PurchaseBillListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('purchases.view',), 'POST': ('purchases.manage_bills',)}
    pagination_class = None

    @extend_schema(tags=['Purchasing'], operation_id='tenants_purchasing_bills_list', responses={200: PurchaseBillSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = PurchaseBill.objects.filter(tenant=request.tenant).select_related('purchase_order', 'supplier').prefetch_related('grns', 'items')
        return Response(PurchaseBillSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_bills_create',
        request=CreatePurchaseBillSerializer,
        responses={201: PurchaseBillSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreatePurchaseBillSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            po = (
                PurchaseOrder.objects.select_for_update()
                .filter(id=data['purchase_order_id'], tenant=request.tenant)
                .select_related('supplier', 'destination_warehouse')
                .first()
            )
            if po is None:
                raise AppBaseException('Purchase order not found.', code='PO_NOT_FOUND', status_code=404)

            grns = list(
                GoodsReceiptNote.objects.select_for_update()
                .filter(id__in=data['grn_ids'], tenant=request.tenant, purchase_order=po)
                .prefetch_related('items__po_item', 'items__product')
            )
            if len(grns) != len(set(data['grn_ids'])):
                raise AppBaseException('All selected GRNs must belong to the target Purchase Order.', code='INVALID_GRN_REFERENCE', status_code=400)

            already_billed = PurchaseBill.objects.filter(
                tenant=request.tenant,
                grns__in=grns,
            ).exclude(status=PurchaseBill.Status.CANCELLED).exists()
            if already_billed:
                raise AppBaseException('One or more selected GRNs are already linked to an active Purchase Bill.', code='GRN_ALREADY_BILLED', status_code=409)

            raw_items = []
            gst_lines = []
            for g in grns:
                for gi in g.items.all():
                    if gi.accepted_quantity <= Decimal('0.000'):
                        continue
                    gst_rate = gi.po_item.gst_rate
                    raw_items.append((gi, gst_rate))
                    gst_lines.append(
                        {
                            'quantity': gi.accepted_quantity,
                            'unit_price': gi.unit_cost,
                            'discount_percent': Decimal('0.00'),
                            'gst_rate': gst_rate,
                        }
                    )

            if not raw_items:
                raise AppBaseException('Selected GRNs have zero accepted units to bill.', code='NO_BILLABLE_UNITS', status_code=400)

            summary = calculate_gst_document(
                source_state=po.supplier.state,
                place_of_supply_state=po.destination_warehouse.state or request.tenant.state,
                pricing_mode='exclusive',
                additional_charges=data.get('additional_charges', Decimal('0.00')),
                lines=gst_lines,
            )
            if request.tenant.tax_registration_type != Tenant.TaxRegime.REGULAR_GST and summary.tax_total > Decimal('0.00'):
                raise AppBaseException(
                    f'Tenant tax regime "{request.tenant.tax_registration_type}" cannot claim Indian GST input tax.',
                    code='TAX_REGIME_GST_DISALLOWED',
                    status_code=400,
                )

            bill = PurchaseBill.objects.create(
                tenant=request.tenant,
                bill_number=next_document_number(request.tenant, 'BILL', data['supplier_invoice_date']),
                supplier_invoice_number=data['supplier_invoice_number'].strip(),
                supplier_invoice_date=data['supplier_invoice_date'],
                due_date=data['due_date'],
                purchase_order=po,
                supplier=po.supplier,
                supply_type=summary.supply_type,
                taxable_value=summary.taxable_value,
                additional_charges=summary.additional_charges,
                cgst_total=summary.cgst_total,
                sgst_total=summary.sgst_total,
                igst_total=summary.igst_total,
                round_off=summary.round_off,
                grand_total=summary.grand_total,
                paid_amount=Decimal('0.00'),
                debited_amount=Decimal('0.00'),
                outstanding_amount=summary.grand_total,
                status=PurchaseBill.Status.RECORDED,
                notes=data.get('notes', '').strip(),
                created_by_name=request.user.full_name or request.user.email,
            )
            bill.grns.set(grns)
            for idx, (gi, gst_rate) in enumerate(raw_items):
                calc = summary.lines[idx]
                PurchaseBillItem.objects.create(
                    bill=bill,
                    product=gi.product,
                    product_name=gi.product_name,
                    sku=gi.sku,
                    hsn_code=gi.po_item.hsn_code,
                    unit_name=gi.unit_name,
                    quantity=gi.accepted_quantity,
                    unit_cost=gi.unit_cost,
                    gst_rate=gst_rate,
                    taxable_value=calc.taxable_value,
                    cgst_amount=calc.cgst_amount,
                    sgst_amount=calc.sgst_amount,
                    igst_amount=calc.igst_amount,
                    line_total=calc.line_total,
                )

            Supplier.objects.filter(id=po.supplier_id).update(outstanding_balance=F('outstanding_balance') + bill.grand_total)
            refreshed = PurchaseBill.objects.filter(id=bill.id).select_related('purchase_order', 'supplier').prefetch_related('grns', 'items').get()
            from apps.finance.posting import post_purchase_bill_journal
            post_purchase_bill_journal(refreshed, request.user.full_name or request.user.email)
            return status.HTTP_201_CREATED, PurchaseBillSerializer(refreshed).data

        st_code, payload = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint='purchasing_bill_create',
            key=idem_key,
            fn=_execute,
        )
        return Response(payload, status=st_code)


class PurchaseBillCancelView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('purchases.manage_bills',)

    @extend_schema(
        tags=['Purchasing'],
        operation_id='tenants_purchasing_bills_cancel',
        request=OpenApiTypes.OBJECT,
        responses={200: PurchaseBillSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, bill_id: str) -> Response:
        bill = PurchaseBill.objects.select_for_update().filter(id=bill_id, tenant=request.tenant).first()
        if bill is None:
            raise AppBaseException('Purchase bill not found.', code='BILL_NOT_FOUND', status_code=404)
        if bill.status == PurchaseBill.Status.CANCELLED:
            raise AppBaseException('Purchase bill is already cancelled.', code='ALREADY_CANCELLED', status_code=409)
        if bill.paid_amount > Decimal('0.00') or bill.debited_amount > Decimal('0.00'):
            raise AppBaseException(
                'Cannot cancel a Purchase Bill that already has supplier payments or debit notes applied.',
                code='BILL_HAS_SETTLEMENTS',
                status_code=409,
            )
        prev_outstanding = bill.outstanding_amount
        bill.status = PurchaseBill.Status.CANCELLED
        bill.outstanding_amount = Decimal('0.00')
        bill.save(update_fields=['status', 'outstanding_amount', 'updated_at'])
        Supplier.objects.filter(id=bill.supplier_id).update(
            outstanding_balance=F('outstanding_balance') - prev_outstanding
        )
        from apps.finance.models import JournalEntry
        from apps.finance.posting import reverse_posted_journal
        orig_je = JournalEntry.objects.filter(
            tenant=request.tenant,
            source_event_type='purchase_bill',
            source_event_id=str(bill.id),
            status=JournalEntry.Status.POSTED,
        ).first()
        if orig_je is not None:
            reverse_posted_journal(
                journal=orig_je,
                reversal_date=timezone.localdate(),
                reason=f'Purchase bill {bill.bill_number} cancelled',
                actor_name=request.user.full_name or request.user.email,
            )
        bill = PurchaseBill.objects.filter(id=bill.id).select_related('purchase_order', 'supplier').prefetch_related('grns', 'items').get()
        return Response(PurchaseBillSerializer(bill).data, status=status.HTTP_200_OK)
