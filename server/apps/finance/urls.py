from django.urls import path

from .views import (
    BankAccountDetailView,
    BankAccountListCreateView,
    CashFlowStatementView,
    ExpenseVoucherActionView,
    ExpenseVoucherListCreateView,
    FinanceDashboardView,
    FinancialStatementsReportView,
    FiscalPeriodActionView,
    FiscalPeriodListView,
    GeneralLedgerReportView,
    GstTaxSummaryView,
    JournalEntryActionView,
    JournalEntryDetailView,
    JournalEntryListCreateView,
    LedgerAccountDetailView,
    LedgerAccountListCreateView,
    StatementLineActionView,
    StatementLineListCreateView,
    SubledgerSummaryView,
    TrialBalanceReportView,
)

urlpatterns = [
    path('tenants/<uuid:tenant_id>/finance/dashboard/', FinanceDashboardView.as_view(), name='tenant-finance-dashboard'),
    path('tenants/<uuid:tenant_id>/finance/accounts/', LedgerAccountListCreateView.as_view(), name='tenant-finance-accounts'),
    path(
        'tenants/<uuid:tenant_id>/finance/accounts/<uuid:account_id>/',
        LedgerAccountDetailView.as_view(),
        name='tenant-finance-account-detail',
    ),
    path('tenants/<uuid:tenant_id>/finance/periods/', FiscalPeriodListView.as_view(), name='tenant-finance-periods'),
    path(
        'tenants/<uuid:tenant_id>/finance/periods/<uuid:period_id>/<str:action>/',
        FiscalPeriodActionView.as_view(),
        name='tenant-finance-period-action',
    ),
    path('tenants/<uuid:tenant_id>/finance/journals/', JournalEntryListCreateView.as_view(), name='tenant-finance-journals'),
    path(
        'tenants/<uuid:tenant_id>/finance/journals/<uuid:journal_id>/',
        JournalEntryDetailView.as_view(),
        name='tenant-finance-journal-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/journals/<uuid:journal_id>/<str:action>/',
        JournalEntryActionView.as_view(),
        name='tenant-finance-journal-action',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reports/general-ledger/',
        GeneralLedgerReportView.as_view(),
        name='tenant-finance-general-ledger',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reports/trial-balance/',
        TrialBalanceReportView.as_view(),
        name='tenant-finance-trial-balance',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reports/statements/',
        FinancialStatementsReportView.as_view(),
        name='tenant-finance-statements',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reports/cash-flow/',
        CashFlowStatementView.as_view(),
        name='tenant-finance-cash-flow',
    ),
    path('tenants/<uuid:tenant_id>/finance/subledgers/', SubledgerSummaryView.as_view(), name='tenant-finance-subledgers'),
    path('tenants/<uuid:tenant_id>/finance/bank-accounts/', BankAccountListCreateView.as_view(), name='tenant-finance-bank-accounts'),
    path(
        'tenants/<uuid:tenant_id>/finance/bank-accounts/<uuid:account_id>/',
        BankAccountDetailView.as_view(),
        name='tenant-finance-bank-account-detail',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reconciliation/lines/',
        StatementLineListCreateView.as_view(),
        name='tenant-finance-reconciliation-lines',
    ),
    path(
        'tenants/<uuid:tenant_id>/finance/reconciliation/lines/<uuid:line_id>/<str:action>/',
        StatementLineActionView.as_view(),
        name='tenant-finance-reconciliation-action',
    ),
    path('tenants/<uuid:tenant_id>/finance/expenses/', ExpenseVoucherListCreateView.as_view(), name='tenant-finance-expenses'),
    path(
        'tenants/<uuid:tenant_id>/finance/expenses/<uuid:expense_id>/<str:action>/',
        ExpenseVoucherActionView.as_view(),
        name='tenant-finance-expense-action',
    ),
    path('tenants/<uuid:tenant_id>/finance/tax/gst-summary/', GstTaxSummaryView.as_view(), name='tenant-finance-gst-summary'),
]
