from django.urls import path

from .views import (
    CreditNoteListView,
    DebitNoteListView,
    PurchaseReturnActionView,
    PurchaseReturnListCreateView,
    ReplacementOrderListView,
    SalesReturnActionView,
    SalesReturnListCreateView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/returns/sales/', SalesReturnListCreateView.as_view(), name='tenant-returns-sales'),
    path(
        'tenants/<uuid:tenant_id>/returns/sales/<uuid:return_id>/<str:action>/',
        SalesReturnActionView.as_view(),
        name='tenant-returns-sales-action',
    ),
    path('tenants/<uuid:tenant_id>/returns/purchases/', PurchaseReturnListCreateView.as_view(), name='tenant-returns-purchases'),
    path(
        'tenants/<uuid:tenant_id>/returns/purchases/<uuid:return_id>/<str:action>/',
        PurchaseReturnActionView.as_view(),
        name='tenant-returns-purchase-action',
    ),
    path('tenants/<uuid:tenant_id>/returns/replacements/', ReplacementOrderListView.as_view(), name='tenant-returns-replacements'),
    path('tenants/<uuid:tenant_id>/billing/credit-notes/', CreditNoteListView.as_view(), name='tenant-billing-credit-notes'),
    path('tenants/<uuid:tenant_id>/billing/debit-notes/', DebitNoteListView.as_view(), name='tenant-billing-debit-notes'),
]
