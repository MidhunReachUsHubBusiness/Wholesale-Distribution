from django.db import models
from django.db.models import Q
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class LedgerAccount(TimeStampedModel):
    class AccountType(models.TextChoices):
        ASSET = 'asset', 'Asset'
        LIABILITY = 'liability', 'Liability'
        EQUITY = 'equity', 'Equity'
        REVENUE = 'revenue', 'Revenue'
        EXPENSE = 'expense', 'Expense'

    class NormalBalance(models.TextChoices):
        DEBIT = 'debit', 'Debit'
        CREDIT = 'credit', 'Credit'

    class SubType(models.TextChoices):
        CASH_AND_BANK = 'cash_and_bank', 'Cash & Bank'
        ACCOUNTS_RECEIVABLE = 'accounts_receivable', 'Accounts Receivable'
        INVENTORY_ASSET = 'inventory_asset', 'Inventory Asset'
        INPUT_TAX_CREDIT = 'input_tax_credit', 'Input Tax Credit'
        OTHER_CURRENT_ASSET = 'other_current_asset', 'Other Current Asset'
        FIXED_ASSET = 'fixed_asset', 'Fixed Asset'
        ACCOUNTS_PAYABLE = 'accounts_payable', 'Accounts Payable'
        GRN_CLEARING = 'grn_clearing', 'GRN Clearing'
        OUTPUT_TAX_PAYABLE = 'output_tax_payable', 'Output Tax Payable'
        OTHER_CURRENT_LIABILITY = 'other_current_liability', 'Other Current Liability'
        OWNER_EQUITY = 'owner_equity', 'Owner Equity'
        RETAINED_EARNINGS = 'retained_earnings', 'Retained Earnings'
        OPENING_BALANCE_EQUITY = 'opening_balance_equity', 'Opening Balance Equity'
        SALES_REVENUE = 'sales_revenue', 'Sales Revenue'
        SALES_RETURNS_CONTRA = 'sales_returns_contra', 'Sales Returns & Allowances'
        OTHER_INCOME = 'other_income', 'Other Income'
        COGS = 'cogs', 'Cost of Goods Sold'
        INVENTORY_ADJUSTMENT = 'inventory_adjustment', 'Inventory Adjustment'
        OPERATING_EXPENSE = 'operating_expense', 'Operating Expense'
        ROUNDING_ADJUSTMENT = 'rounding_adjustment', 'Rounding Adjustment'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='ledger_accounts')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True, default='')
    account_type = models.CharField(max_length=16, choices=AccountType.choices, db_index=True)
    sub_type = models.CharField(max_length=32, choices=SubType.choices, db_index=True)
    normal_balance = models.CharField(max_length=8, choices=NormalBalance.choices)
    parent_account = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='child_accounts')
    system_key = models.CharField(max_length=48, blank=True, default='')
    is_system_control = models.BooleanField(default=False)
    allow_direct_posting = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = 'finance_ledger_account'
        ordering = ('code',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'code'], name='uq_fin_acc_tenant_code'),
            models.UniqueConstraint(
                fields=['tenant', 'system_key'],
                condition=~Q(system_key=''),
                name='uq_fin_acc_tenant_syskey_nonempty',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.code} - {self.name}'


class FiscalPeriod(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = 'open', 'Open'
        SOFT_CLOSED = 'soft_closed', 'Soft Closed'
        CLOSED = 'closed', 'Closed'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='fiscal_periods')
    fiscal_year_label = models.CharField(max_length=32)
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=80)
    start_date = models.DateField()
    end_date = models.DateField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN, db_index=True)
    closed_by_name = models.CharField(max_length=160, blank=True, default='')
    closed_at = models.DateTimeField(null=True, blank=True)
    reopened_by_name = models.CharField(max_length=160, blank=True, default='')
    reopened_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'finance_fiscal_period'
        ordering = ('start_date',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'code'], name='uq_fin_period_tenant_code'),
        ]


class JournalEntry(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        POSTED = 'posted', 'Posted'
        REVERSED = 'reversed', 'Reversed'

    class EntryKind(models.TextChoices):
        STANDARD = 'standard', 'Standard'
        OPENING = 'opening', 'Opening'
        AUTOMATED = 'automated', 'Automated'
        REVERSAL = 'reversal', 'Reversal'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='journal_entries')
    journal_number = models.CharField(max_length=64)
    entry_date = models.DateField(db_index=True)
    period = models.ForeignKey(FiscalPeriod, on_delete=models.PROTECT, related_name='journal_entries')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT, db_index=True)
    entry_kind = models.CharField(max_length=16, choices=EntryKind.choices, default=EntryKind.STANDARD)
    reference = models.CharField(max_length=120, blank=True, default='')
    memo = models.TextField()
    source_event_type = models.CharField(max_length=40, default='manual', db_index=True)
    source_event_id = models.CharField(max_length=80, blank=True, default='', db_index=True)
    source_document_number = models.CharField(max_length=80, blank=True, default='')
    idempotency_key = models.CharField(max_length=160, blank=True, default='')

    reversed_journal = models.ForeignKey(
        'self', on_delete=models.SET_NULL, null=True, blank=True, related_name='reversed_by_entries'
    )
    reversal_reason = models.TextField(blank=True, default='')
    total_debit_minor = models.BigIntegerField(default=0)
    total_credit_minor = models.BigIntegerField(default=0)
    currency = models.CharField(max_length=10, default='INR')
    audit_trail = models.JSONField(default=list, blank=True)
    created_by_name = models.CharField(max_length=160)
    posted_by_name = models.CharField(max_length=160, blank=True, default='')
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'finance_journal_entry'
        ordering = ('-entry_date', '-created_at')
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'journal_number'], name='uq_fin_je_tenant_num'),
            models.UniqueConstraint(
                fields=['tenant', 'idempotency_key'],
                condition=~Q(idempotency_key=''),
                name='uq_fin_je_tenant_idem_nonempty',
            ),
        ]


class JournalLine(TimeStampedModel):
    journal = models.ForeignKey(JournalEntry, on_delete=models.CASCADE, related_name='lines')
    line_number = models.PositiveIntegerField()
    account = models.ForeignKey(LedgerAccount, on_delete=models.PROTECT, related_name='journal_lines')
    debit_minor = models.BigIntegerField(default=0)
    credit_minor = models.BigIntegerField(default=0)
    description = models.TextField(blank=True, default='')
    party_type = models.CharField(max_length=16, blank=True, default='')
    party_id = models.UUIDField(null=True, blank=True, db_index=True)
    party_name = models.CharField(max_length=200, blank=True, default='')

    class Meta:
        db_table = 'finance_journal_line'
        ordering = ('line_number',)
        constraints = [
            models.CheckConstraint(condition=Q(debit_minor__gte=0), name='chk_fin_jline_debit_nonneg'),
            models.CheckConstraint(condition=Q(credit_minor__gte=0), name='chk_fin_jline_credit_nonneg'),
        ]


class CashBankAccount(TimeStampedModel):
    class AccountKind(models.TextChoices):
        CASH = 'cash', 'Cash'
        BANK = 'bank', 'Bank'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='cash_bank_accounts')
    account_name = models.CharField(max_length=160)
    account_kind = models.CharField(max_length=16, choices=AccountKind.choices, default=AccountKind.BANK)
    bank_name = models.CharField(max_length=140, blank=True, default='')
    account_number_masked = models.CharField(max_length=40, blank=True, default='')
    ifsc_code = models.CharField(max_length=32, blank=True, default='')
    gl_account = models.ForeignKey(LedgerAccount, on_delete=models.PROTECT, related_name='cash_bank_accounts')
    is_default = models.BooleanField(default=False)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)

    class Meta:
        db_table = 'finance_cash_bank_account'
        ordering = ('-is_default', 'account_name')


class BankStatementLine(TimeStampedModel):
    class Direction(models.TextChoices):
        DEPOSIT = 'deposit', 'Deposit'
        WITHDRAWAL = 'withdrawal', 'Withdrawal'

    class Status(models.TextChoices):
        UNMATCHED = 'unmatched', 'Unmatched'
        MATCHED = 'matched', 'Matched'
        EXCLUDED = 'excluded', 'Excluded'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='bank_statement_lines')
    bank_account = models.ForeignKey(CashBankAccount, on_delete=models.CASCADE, related_name='statement_lines')
    statement_date = models.DateField(db_index=True)
    description = models.CharField(max_length=255)
    reference = models.CharField(max_length=120, blank=True, default='')
    direction = models.CharField(max_length=16, choices=Direction.choices)
    amount_minor = models.BigIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.UNMATCHED, db_index=True)
    matched_journal = models.ForeignKey(JournalEntry, on_delete=models.SET_NULL, null=True, blank=True, related_name='matched_statement_lines')
    matched_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'finance_bank_statement_line'
        ordering = ('-statement_date', '-created_at')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'matched_journal'],
                condition=Q(status='matched', matched_journal__isnull=False),
                name='uq_fin_stmt_single_match_per_journal',
            ),
        ]


class ExpenseVoucher(TimeStampedModel):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        APPROVED = 'approved', 'Approved'
        POSTED = 'posted', 'Posted'
        CANCELLED = 'cancelled', 'Cancelled'

    class SettlementMode(models.TextChoices):
        PAID_IMMEDIATELY = 'paid_immediately', 'Paid Immediately'
        ACCOUNTS_PAYABLE = 'accounts_payable', 'Accounts Payable'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='expense_vouchers')
    voucher_number = models.CharField(max_length=64)
    expense_date = models.DateField(default=timezone.localdate)
    category_account = models.ForeignKey(LedgerAccount, on_delete=models.PROTECT, related_name='expense_vouchers')
    vendor_name = models.CharField(max_length=200)
    vendor_gstin = models.CharField(max_length=32, blank=True, default='')
    supplier = models.ForeignKey('suppliers.Supplier', on_delete=models.SET_NULL, null=True, blank=True)
    description = models.TextField()
    supply_type = models.CharField(max_length=16, default='intra_state')
    gst_rate = models.PositiveSmallIntegerField(default=18)
    tax_eligible_for_itc = models.BooleanField(default=True)
    taxable_minor = models.BigIntegerField(default=0)
    cgst_minor = models.BigIntegerField(default=0)
    sgst_minor = models.BigIntegerField(default=0)
    igst_minor = models.BigIntegerField(default=0)
    total_minor = models.BigIntegerField(default=0)
    settlement_mode = models.CharField(max_length=24, choices=SettlementMode.choices, default=SettlementMode.PAID_IMMEDIATELY)
    payment_account = models.ForeignKey(CashBankAccount, on_delete=models.SET_NULL, null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT, db_index=True)
    posted_journal = models.ForeignKey(JournalEntry, on_delete=models.SET_NULL, null=True, blank=True, related_name='expense_vouchers')
    created_by_name = models.CharField(max_length=160)
    approved_by_name = models.CharField(max_length=160, blank=True, default='')

    class Meta:
        db_table = 'finance_expense_voucher'
        ordering = ('-expense_date', '-created_at')
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'voucher_number'], name='uq_fin_exp_tenant_num'),
        ]
