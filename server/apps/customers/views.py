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

from .models import Customer, CustomerGroup, CustomerProductDiscount
from .serializers import (
    CustomerGroupSerializer,
    CustomerGroupWriteSerializer,
    CustomerSerializer,
    CustomerWriteSerializer,
)


def _format_address_json(addr: dict) -> dict:
    clean = {
        'addressLine1': addr.get('address_line1', '').strip(),
        'city': addr.get('city', '').strip(),
        'state': addr.get('state', '').strip(),
        'postalCode': addr.get('postal_code', '').strip(),
        'country': addr.get('country', 'India').strip() or 'India',
    }
    if addr.get('address_line2'):
        clean['addressLine2'] = addr['address_line2'].strip()
    if addr.get('district'):
        clean['district'] = addr['district'].strip()
    return clean


def _sync_customer_product_discounts(customer: Customer, items: list[dict]) -> None:
    customer.product_discounts.all().delete()
    if not items:
        return
    product_ids = [item['product_id'] for item in items]
    products_by_id = {
        p.id: p for p in Product.objects.filter(tenant=customer.tenant, id__in=product_ids)
    }
    for item in items:
        product = products_by_id.get(item['product_id'])
        if product is None:
            raise AppBaseException(
                'Referenced product in customer discounts does not belong to this tenant.',
                code='INVALID_PRODUCT_REFERENCE',
                status_code=400,
            )
        CustomerProductDiscount.objects.create(
            tenant=customer.tenant,
            customer=customer,
            product=product,
            discount_percent=item.get('discount_percent', Decimal('0.00')),
            custom_price=item.get('custom_price'),
        )


class CustomerGroupListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('customers.view',),
        'POST': ('customers.create',),
    }
    pagination_class = None

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customer_groups_list',
        responses={200: CustomerGroupSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = CustomerGroup.objects.filter(tenant=request.tenant).annotate(
            _customer_count=Count('customers', distinct=True)
        )
        return Response(CustomerGroupSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customer_groups_create',
        request=CustomerGroupWriteSerializer,
        responses={201: CustomerGroupSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CustomerGroupWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        name_clean = data['name'].strip()
        if CustomerGroup.objects.filter(tenant=request.tenant, name__iexact=name_clean).exists():
            raise AppBaseException(
                f'Customer group "{name_clean}" already exists.',
                code='DUPLICATE_CUSTOMER_GROUP',
                status_code=409,
            )
        grp = CustomerGroup.objects.create(
            tenant=request.tenant,
            name=name_clean,
            description=data.get('description', '').strip(),
            default_price_level=data['default_price_level'],
            default_discount_percent=data['default_discount_percent'],
            status=data['status'],
        )
        return Response(CustomerGroupSerializer(grp).data, status=status.HTTP_201_CREATED)


class CustomerGroupDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('customers.update',)

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customer_groups_partial_update',
        request=CustomerGroupWriteSerializer,
        responses={200: CustomerGroupSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, group_id: str) -> Response:
        grp = CustomerGroup.objects.filter(id=group_id, tenant=request.tenant).first()
        if grp is None:
            raise AppBaseException('Customer group not found.', code='GROUP_NOT_FOUND', status_code=404)

        serializer = CustomerGroupWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'name' in data:
            name_clean = data['name'].strip()
            if (
                CustomerGroup.objects.filter(tenant=request.tenant, name__iexact=name_clean)
                .exclude(id=grp.id)
                .exists()
            ):
                raise AppBaseException(
                    f'Customer group "{name_clean}" already exists.',
                    code='DUPLICATE_CUSTOMER_GROUP',
                    status_code=409,
                )
            grp.name = name_clean
        if 'description' in data:
            grp.description = data['description'].strip()
        if 'default_price_level' in data:
            grp.default_price_level = data['default_price_level']
        if 'default_discount_percent' in data:
            grp.default_discount_percent = data['default_discount_percent']
        if 'status' in data:
            grp.status = data['status']
        grp.save()
        return Response(CustomerGroupSerializer(grp).data, status=status.HTTP_200_OK)


class CustomerListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('customers.view',),
        'POST': ('customers.create',),
    }

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customers_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('groupId', str, required=False),
            OpenApiParameter('customerType', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('sortBy', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: CustomerSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            Customer.objects.filter(tenant=request.tenant)
            .select_related('group')
            .prefetch_related('product_discounts__product')
        )
        search = (request.query_params.get('search') or '').strip()
        group_id = (request.query_params.get('groupId') or 'all').strip()
        cust_type = (request.query_params.get('customerType') or 'all').strip()
        cust_status = (request.query_params.get('status') or 'all').strip()
        sort_by = (request.query_params.get('sortBy') or 'recent').strip()

        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(contact_person__icontains=search)
                | Q(email__icontains=search)
                | Q(gstin__icontains=search)
            )
        if group_id != 'all':
            qs = qs.filter(group_id=group_id)
        if cust_type != 'all':
            qs = qs.filter(customer_type=cust_type)
        if cust_status != 'all':
            qs = qs.filter(status=cust_status)

        if sort_by == 'name':
            qs = qs.order_by('name')
        elif sort_by == 'balance_desc':
            qs = qs.order_by('-outstanding_balance', 'name')
        elif sort_by == 'credit_desc':
            qs = qs.order_by('-credit_limit', 'name')
        else:
            qs = qs.order_by('-created_at')

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = CustomerSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customers_create',
        request=CustomerWriteSerializer,
        responses={201: CustomerSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CustomerWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        code_upper = data['code'].strip().upper()
        if Customer.objects.filter(tenant=request.tenant, code=code_upper).exists():
            raise AppBaseException(
                f'Customer code "{code_upper}" already exists.',
                code='DUPLICATE_CUSTOMER_CODE',
                status_code=409,
                field_errors={'code': 'Customer code must be unique.'},
            )

        group = None
        if data.get('group_id'):
            group = CustomerGroup.objects.filter(id=data['group_id'], tenant=request.tenant).first()
            if group is None:
                raise AppBaseException('Customer group not found.', code='GROUP_NOT_FOUND', status_code=400)

        billing = _format_address_json(data['billing_address'])
        same_as_billing = bool(data.get('shipping_same_as_billing', True))
        shipping = billing if same_as_billing else _format_address_json(data.get('shipping_address') or data['billing_address'])
        opening_bal = data.get('opening_balance', Decimal('0.00'))

        customer = Customer.objects.create(
            tenant=request.tenant,
            name=data['name'].strip(),
            code=code_upper,
            customer_type=data['customer_type'],
            group=group,
            contact_person=data['contact_person'].strip(),
            phone=data['phone'].strip(),
            alternate_phone=data.get('alternate_phone', '').strip(),
            email=data.get('email', '').strip().lower(),
            billing_address=billing,
            shipping_same_as_billing=same_as_billing,
            shipping_address=shipping,
            gstin=data.get('gstin', '').strip().upper(),
            pan=data.get('pan', '').strip().upper(),
            tax_registration_type=data['tax_registration_type'],
            credit_limit=data.get('credit_limit', Decimal('0.00')),
            payment_terms=data['payment_terms'],
            custom_payment_days=data.get('custom_payment_days'),
            opening_balance=opening_bal,
            outstanding_balance=opening_bal,
            preferred_payment_method=data['preferred_payment_method'],
            default_price_level=data['default_price_level'],
            discount_percent=data.get('discount_percent', Decimal('0.00')),
            price_rule_notes=data.get('price_rule_notes', '').strip(),
            status=data['status'],
        )
        _sync_customer_product_discounts(customer, data.get('product_discounts') or [])
        if opening_bal > Decimal('0.00'):
            from apps.finance.posting import post_party_opening_balance_journal
            post_party_opening_balance_journal(
                tenant=request.tenant,
                party_type='customer',
                party_id=customer.id,
                party_name=customer.name,
                opening_balance=opening_bal,
                actor_name=request.user.full_name or request.user.email,
            )
        customer = (
            Customer.objects.filter(id=customer.id)
            .select_related('group')
            .prefetch_related('product_discounts__product')
            .get()
        )
        return Response(CustomerSerializer(customer).data, status=status.HTTP_201_CREATED)


class CustomerDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('customers.view',),
        'PATCH': ('customers.update',),
        'DELETE': ('customers.delete',),
    }

    def _get_customer(self, tenant, customer_id: str) -> Customer:
        cust = (
            Customer.objects.filter(id=customer_id, tenant=tenant)
            .select_related('group')
            .prefetch_related('product_discounts__product')
            .first()
        )
        if cust is None:
            raise AppBaseException('Customer not found.', code='CUSTOMER_NOT_FOUND', status_code=404)
        return cust

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customers_retrieve',
        responses={200: CustomerSerializer},
    )
    def get(self, request: Request, tenant_id: str, customer_id: str) -> Response:
        cust = self._get_customer(request.tenant, customer_id)
        return Response(CustomerSerializer(cust).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customers_partial_update',
        request=CustomerWriteSerializer,
        responses={200: CustomerSerializer},
    )
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, customer_id: str) -> Response:
        cust = self._get_customer(request.tenant, customer_id)
        serializer = CustomerWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'code' in data:
            code_upper = data['code'].strip().upper()
            if Customer.objects.filter(tenant=request.tenant, code=code_upper).exclude(id=cust.id).exists():
                raise AppBaseException(
                    f'Customer code "{code_upper}" already exists.',
                    code='DUPLICATE_CUSTOMER_CODE',
                    status_code=409,
                    field_errors={'code': 'Customer code must be unique.'},
                )
            cust.code = code_upper

        if 'group_id' in data:
            if data['group_id'] is None:
                cust.group = None
            else:
                group = CustomerGroup.objects.filter(id=data['group_id'], tenant=request.tenant).first()
                if group is None:
                    raise AppBaseException('Customer group not found.', code='GROUP_NOT_FOUND', status_code=400)
                cust.group = group

        if 'billing_address' in data:
            cust.billing_address = _format_address_json(data['billing_address'])
        if 'shipping_same_as_billing' in data:
            cust.shipping_same_as_billing = bool(data['shipping_same_as_billing'])
        if cust.shipping_same_as_billing:
            cust.shipping_address = cust.billing_address
        elif 'shipping_address' in data:
            cust.shipping_address = _format_address_json(data['shipping_address'])

        direct_fields = (
            'name', 'customer_type', 'contact_person', 'phone', 'alternate_phone', 'email',
            'gstin', 'pan', 'tax_registration_type', 'credit_limit', 'payment_terms',
            'custom_payment_days', 'preferred_payment_method', 'default_price_level',
            'discount_percent', 'price_rule_notes', 'status',
        )
        for field in direct_fields:
            if field in data:
                val = data[field]
                if field == 'email' and isinstance(val, str):
                    val = val.strip().lower()
                elif isinstance(val, str):
                    val = val.strip()
                setattr(cust, field, val)

        cust.save()
        if 'product_discounts' in data:
            _sync_customer_product_discounts(cust, data['product_discounts'])

        cust = self._get_customer(request.tenant, str(cust.id))
        return Response(CustomerSerializer(cust).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Customers'],
        operation_id='tenants_customers_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'CustomerDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    @transaction.atomic
    def delete(self, request: Request, tenant_id: str, customer_id: str) -> Response:
        cust = self._get_customer(request.tenant, customer_id)
        if cust.outstanding_balance > Decimal('0.00'):
            raise AppBaseException(
                'Settle customer outstanding balance before removing this customer.',
                code='CUSTOMER_HAS_BALANCE',
                status_code=400,
            )
        try:
            cust.delete()
        except ProtectedError:
            raise AppBaseException(
                'Customer is referenced by orders/invoices and cannot be deleted; mark inactive instead.',
                code='CUSTOMER_IN_USE',
                status_code=400,
            )
        return Response({'success': True}, status=status.HTTP_200_OK)
