from decimal import Decimal

from django.db import transaction
from django.db.models import Count, ProtectedError, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.models import Product
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import Supplier, SupplierAttachment, SupplierProductLink
from .serializers import (
    AssociateSupplierProductSerializer,
    SupplierProductLinkSerializer,
    SupplierSerializer,
    SupplierWriteSerializer,
)


def _sync_supplier_attachments(supplier: Supplier, items: list[dict]) -> None:
    supplier.attachments.all().delete()
    for item in items:
        name = str(item.get('name') or '').strip()
        if name:
            SupplierAttachment.objects.create(
                tenant=supplier.tenant,
                supplier=supplier,
                name=name[:255],
                size_label=str(item.get('size_label') or item.get('sizeLabel') or '')[:64],
            )


class SupplierListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('suppliers.view',),
        'POST': ('suppliers.create',),
    }

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('category', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('sortBy', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: SupplierSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            Supplier.objects.filter(tenant=request.tenant)
            .prefetch_related('attachments')
            .annotate(_supplied_product_count=Count('product_links', distinct=True))
        )
        search = (request.query_params.get('search') or '').strip()
        category = (request.query_params.get('category') or '').strip()
        sup_status = (request.query_params.get('status') or 'all').strip()
        sort_by = (request.query_params.get('sortBy') or 'recent').strip()

        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(contact_person__icontains=search)
                | Q(email__icontains=search)
                | Q(city__icontains=search)
                | Q(gstin__icontains=search)
            )
        if category and category != 'all':
            qs = qs.filter(category=category)
        if sup_status != 'all':
            qs = qs.filter(status=sup_status)

        if sort_by == 'name':
            qs = qs.order_by('name')
        elif sort_by == 'balance_desc':
            qs = qs.order_by('-outstanding_balance', 'name')
        else:
            qs = qs.order_by('-created_at')

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = SupplierSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_create',
        request=SupplierWriteSerializer,
        responses={201: SupplierSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = SupplierWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        code_upper = data['code'].strip().upper()
        if Supplier.objects.filter(tenant=request.tenant, code=code_upper).exists():
            raise AppBaseException(
                f'Supplier code "{code_upper}" already exists.',
                code='DUPLICATE_SUPPLIER_CODE',
                status_code=409,
                field_errors={'code': 'Supplier code must be unique.'},
            )

        opening_bal = data.get('opening_balance', Decimal('0.00'))
        supplier = Supplier.objects.create(
            tenant=request.tenant,
            name=data['name'].strip(),
            code=code_upper,
            contact_person=data['contact_person'].strip(),
            phone=data['phone'].strip(),
            alternate_phone=data.get('alternate_phone', '').strip(),
            email=data.get('email', '').strip().lower(),
            website=data.get('website', '').strip(),
            address_line1=data['address_line1'].strip(),
            address_line2=data.get('address_line2', '').strip(),
            city=data['city'].strip(),
            district=data.get('district', '').strip(),
            state=data['state'].strip(),
            postal_code=data['postal_code'].strip(),
            country=data['country'].strip(),
            gstin=data.get('gstin', '').strip().upper(),
            pan=data.get('pan', '').strip().upper(),
            registration_number=data.get('registration_number', '').strip(),
            tax_registration_type=data['tax_registration_type'],
            payment_terms=data['payment_terms'],
            custom_payment_days=data.get('custom_payment_days'),
            credit_limit=data.get('credit_limit', Decimal('0.00')),
            opening_balance=opening_bal,
            outstanding_balance=opening_bal,
            bank_name=data.get('bank_name', '').strip(),
            account_number=data.get('account_number', '').strip(),
            ifsc_code=data.get('ifsc_code', '').strip().upper(),
            category=data.get('category', 'General Wholesale').strip() or 'General Wholesale',
            notes=data.get('notes', '').strip(),
            status=data['status'],
        )
        _sync_supplier_attachments(supplier, data.get('attachments') or [])
        if opening_bal > Decimal('0.00'):
            from apps.finance.posting import post_party_opening_balance_journal
            post_party_opening_balance_journal(
                tenant=request.tenant,
                party_type='supplier',
                party_id=supplier.id,
                party_name=supplier.name,
                opening_balance=opening_bal,
                actor_name=request.user.full_name or request.user.email,
            )
        return Response(SupplierSerializer(supplier).data, status=status.HTTP_201_CREATED)


class SupplierDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('suppliers.view',),
        'PATCH': ('suppliers.update',),
        'DELETE': ('suppliers.delete',),
    }

    def _get_supplier(self, tenant, supplier_id: str) -> Supplier:
        sup = (
            Supplier.objects.filter(id=supplier_id, tenant=tenant)
            .prefetch_related('attachments')
            .first()
        )
        if sup is None:
            raise AppBaseException('Supplier not found.', code='SUPPLIER_NOT_FOUND', status_code=404)
        return sup

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_retrieve',
        responses={200: SupplierSerializer},
    )
    def get(self, request: Request, tenant_id: str, supplier_id: str) -> Response:
        sup = self._get_supplier(request.tenant, supplier_id)
        return Response(SupplierSerializer(sup).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_partial_update',
        request=SupplierWriteSerializer,
        responses={200: SupplierSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, supplier_id: str) -> Response:
        sup = self._get_supplier(request.tenant, supplier_id)
        serializer = SupplierWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'code' in data:
            code_upper = data['code'].strip().upper()
            if Supplier.objects.filter(tenant=request.tenant, code=code_upper).exclude(id=sup.id).exists():
                raise AppBaseException(
                    f'Supplier code "{code_upper}" already exists.',
                    code='DUPLICATE_SUPPLIER_CODE',
                    status_code=409,
                    field_errors={'code': 'Supplier code must be unique.'},
                )
            sup.code = code_upper

        direct_fields = (
            'name', 'contact_person', 'phone', 'alternate_phone', 'email', 'website',
            'address_line1', 'address_line2', 'city', 'district', 'state', 'postal_code', 'country',
            'gstin', 'pan', 'registration_number', 'tax_registration_type',
            'payment_terms', 'custom_payment_days', 'credit_limit',
            'bank_name', 'account_number', 'ifsc_code', 'category', 'notes', 'status',
        )
        for field in direct_fields:
            if field in data:
                val = data[field]
                if field == 'email' and isinstance(val, str):
                    val = val.strip().lower()
                elif field == 'ifsc_code' and isinstance(val, str):
                    val = val.strip().upper()
                elif isinstance(val, str):
                    val = val.strip()
                setattr(sup, field, val)

        sup.save()
        if 'attachments' in data:
            _sync_supplier_attachments(sup, data['attachments'])
        return Response(SupplierSerializer(sup).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'SupplierDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, supplier_id: str) -> Response:
        sup = self._get_supplier(request.tenant, supplier_id)
        if sup.outstanding_balance > Decimal('0.00'):
            raise AppBaseException(
                'Settle supplier outstanding balance before deleting this supplier.',
                code='SUPPLIER_HAS_BALANCE',
                status_code=400,
            )
        try:
            sup.delete()
        except ProtectedError:
            raise AppBaseException(
                'Supplier is referenced by historical documents and cannot be deleted; mark inactive instead.',
                code='SUPPLIER_IN_USE',
                status_code=400,
            )
        return Response({'success': True}, status=status.HTTP_200_OK)


class SupplierProductListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('suppliers.view',),
        'POST': ('suppliers.update',),
    }
    pagination_class = None

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_products_list',
        responses={200: SupplierProductLinkSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str, supplier_id: str) -> Response:
        sup = Supplier.objects.filter(id=supplier_id, tenant=request.tenant).first()
        if sup is None:
            raise AppBaseException('Supplier not found.', code='SUPPLIER_NOT_FOUND', status_code=404)
        links = sup.product_links.select_related('supplier', 'product').all()
        return Response(SupplierProductLinkSerializer(links, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_products_create',
        request=AssociateSupplierProductSerializer,
        responses={201: SupplierProductLinkSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, supplier_id: str) -> Response:
        sup = Supplier.objects.filter(id=supplier_id, tenant=request.tenant).first()
        if sup is None:
            raise AppBaseException('Supplier not found.', code='SUPPLIER_NOT_FOUND', status_code=404)

        serializer = AssociateSupplierProductSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        product = Product.objects.filter(id=data['product_id'], tenant=request.tenant).first()
        if product is None:
            raise AppBaseException('Product not found.', code='PRODUCT_NOT_FOUND', status_code=404)

        link, created = SupplierProductLink.objects.update_or_create(
            tenant=request.tenant,
            supplier=sup,
            product=product,
            defaults={
                'supplier_product_code': data['supplier_product_code'].strip().upper(),
                'purchase_price': data['purchase_price'],
                'min_order_quantity': data['min_order_quantity'],
                'lead_time_days': data['lead_time_days'],
                'is_preferred': data['is_preferred'],
            },
        )
        if data['is_preferred']:
            SupplierProductLink.objects.filter(
                tenant=request.tenant,
                product=product,
            ).exclude(id=link.id).update(is_preferred=False)
            if product.preferred_supplier_id != sup.id:
                product.preferred_supplier = sup
                product.save(update_fields=['preferred_supplier', 'updated_at'])

        return Response(
            SupplierProductLinkSerializer(link).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class SupplierProductDeleteView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('suppliers.update',)

    @extend_schema(
        tags=['Suppliers'],
        operation_id='tenants_suppliers_products_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'SupplierProductDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    def delete(self, request: Request, tenant_id: str, supplier_id: str, link_id: str) -> Response:
        link = SupplierProductLink.objects.filter(
            id=link_id,
            supplier_id=supplier_id,
            tenant=request.tenant,
        ).first()
        if link is None:
            raise AppBaseException('Supplier product link not found.', code='LINK_NOT_FOUND', status_code=404)
        link.delete()
        return Response({'success': True}, status=status.HTTP_200_OK)
