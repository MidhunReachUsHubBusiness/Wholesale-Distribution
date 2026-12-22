from django.urls import path

from .views import (
    DispatchActionView,
    DispatchListCreateView,
    FulfilmentDashboardView,
    PackingRecordView,
    PaymentListView,
    PickingActionView,
    PickingListView,
    PurchaseBillPaymentView,
    SalesDashboardView,
    SalesInvoiceActionView,
    SalesInvoiceDetailView,
    SalesInvoiceListCreateView,
    SalesInvoicePaymentView,
    SalesOrderActionView,
    SalesOrderDetailView,
    SalesOrderListCreateView,
    SalesQuotationActionView,
    SalesQuotationListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/sales/dashboard/', SalesDashboardView.as_view(), name='tenant-sales-dashboard'),
    path('tenants/<uuid:tenant_id>/sales/quotations/', SalesQuotationListCreateView.as_view(), name='tenant-sales-quotations'),
    path(
        'tenants/<uuid:tenant_id>/sales/quotations/<uuid:quotation_id>/<str:action>/',
        SalesQuotationActionView.as_view(),
        name='tenant-sales-quotation-action',
    ),
    path('tenants/<uuid:tenant_id>/sales/orders/', SalesOrderListCreateView.as_view(), name='tenant-sales-orders'),
    path(
        'tenants/<uuid:tenant_id>/sales/orders/<uuid:order_id>/',
        SalesOrderDetailView.as_view(),
        name='tenant-sales-order-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/sales/orders/<uuid:order_id>/<str:action>/',
        SalesOrderActionView.as_view(),
        name='tenant-sales-order-action',
    ),
    path('tenants/<uuid:tenant_id>/fulfilment/dashboard/', FulfilmentDashboardView.as_view(), name='tenant-fulfilment-dashboard'),
    path('tenants/<uuid:tenant_id>/fulfilment/picking/', PickingListView.as_view(), name='tenant-fulfilment-picking'),
    path(
        'tenants/<uuid:tenant_id>/fulfilment/picking/<uuid:picking_id>/<str:action>/',
        PickingActionView.as_view(),
        name='tenant-fulfilment-picking-action',
    ),
    path('tenants/<uuid:tenant_id>/fulfilment/packing/', PackingRecordView.as_view(), name='tenant-fulfilment-packing'),
    path('tenants/<uuid:tenant_id>/fulfilment/dispatches/', DispatchListCreateView.as_view(), name='tenant-fulfilment-dispatches'),
    path(
        'tenants/<uuid:tenant_id>/fulfilment/dispatches/<uuid:dispatch_id>/<str:action>/',
        DispatchActionView.as_view(),
        name='tenant-fulfilment-dispatch-action',
    ),
    path('tenants/<uuid:tenant_id>/billing/invoices/', SalesInvoiceListCreateView.as_view(), name='tenant-billing-invoices'),
    path(
        'tenants/<uuid:tenant_id>/billing/invoices/<uuid:invoice_id>/',
        SalesInvoiceDetailView.as_view(),
        name='tenant-billing-invoice-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/billing/invoices/<uuid:invoice_id>/payments/',
        SalesInvoicePaymentView.as_view(),
        name='tenant-billing-invoice-payments',
    ),
    path(
        'tenants/<uuid:tenant_id>/billing/invoices/<uuid:invoice_id>/<str:action>/',
        SalesInvoiceActionView.as_view(),
        name='tenant-billing-invoice-action',
    ),
    path(
        'tenants/<uuid:tenant_id>/purchasing/bills/<uuid:bill_id>/payments/',
        PurchaseBillPaymentView.as_view(),
        name='tenant-purchasing-bill-payments',
    ),
    path('tenants/<uuid:tenant_id>/billing/payments/', PaymentListView.as_view(), name='tenant-billing-payments'),
]
