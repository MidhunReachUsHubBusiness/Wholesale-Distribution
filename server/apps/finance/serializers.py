from decimal import Decimal

from rest_framework import serializers

from apps.tenancy.serializers import _GSTIN_RE

from .models import (
    BankStatementLine,
    CashBankAccount,
    ExpenseVoucher,
    FiscalPeriod,
    JournalEntry,
    JournalLine,
    LedgerAccount,
)
from .posting import minor_to_str


class CreateLedgerAccountSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=32)
    name = serializers.CharField(max_length=160)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    account_type = serializers.ChoiceField(choices=LedgerAccount.AccountType.choices)
    sub_type = serializers.ChoiceField(choices=LedgerAccount.SubType.choices)
    parent_account_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    allow_direct_posting = serializers.BooleanField(default=True)


class UpdateLedgerAccountSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)
    allow_direct_posting = serializers.BooleanField(required=False)


class FiscalPeriodSerializer(serializers.ModelSerializer):
    class Meta:
        model = FiscalPeriod
        fields = (
            'id', 'tenant_id', 'fiscal_year_label', 'code', 'name',
            'start_date', 'end_date', 'status', 'closed_by_name', 'closed_at',
            'reopened_by_name', 'reopened_at', 'notes',
        )


class JournalLineSerializer(serializers.ModelSerializer):
    account_code = serializers.CharField(source='account.code', read_only=True)
    account_name = serializers.CharField(source='account.name', read_only=True)
    account_type = serializers.CharField(source='account.account_type', read_only=True)
    debit_amount = serializers.SerializerMethodField()
    credit_amount = serializers.SerializerMethodField()

    class Meta:
        model = JournalLine
        fields = (
            'id', 'line_number', 'account_id', 'account_code', 'account_name',
            'account_type', 'debit_minor', 'credit_minor', 'debit_amount',
            'credit_amount', 'description', 'party_type', 'party_id', 'party_name',
        )

    def get_debit_amount(self, obj: JournalLine) -> str:
        return minor_to_str(obj.debit_minor)

    def get_credit_amount(self, obj: JournalLine) -> str:
        return minor_to_str(obj.credit_minor)


class JournalEntrySerializer(serializers.ModelSerializer):
    period_name = serializers.CharField(source='period.name', read_only=True)
    reversed_journal_number = serializers.SerializerMethodField()
    reversed_by_journal_id = serializers.SerializerMethodField()
    reversed_by_journal_number = serializers.SerializerMethodField()
    total_debit = serializers.SerializerMethodField()
    total_credit = serializers.SerializerMethodField()
    lines = JournalLineSerializer(many=True, read_only=True)

    class Meta:
        model = JournalEntry
        fields = (
            'id', 'tenant_id', 'journal_number', 'entry_date', 'period_id',
            'period_name', 'status', 'entry_kind', 'reference', 'memo',
            'source_event_type', 'source_event_id', 'source_document_number',
            'idempotency_key', 'reversed_journal_id', 'reversed_journal_number',
            'reversed_by_journal_id', 'reversed_by_journal_number', 'reversal_reason',
            'lines', 'total_debit_minor', 'total_credit_minor', 'total_debit',
            'total_credit', 'currency', 'audit_trail', 'created_by_name',
            'posted_by_name', 'posted_at', 'created_at', 'updated_at',
        )

    def get_reversed_journal_number(self, obj) -> str | None:
        return obj.reversed_journal.journal_number if obj.reversed_journal else None

    def get_reversed_by_journal_id(self, obj) -> str | None:
        rev = obj.reversed_by_entries.first()
        return str(rev.id) if rev else None

    def get_reversed_by_journal_number(self, obj) -> str | None:
        rev = obj.reversed_by_entries.first()
        return rev.journal_number if rev else None

    def get_total_debit(self, obj: JournalEntry) -> str:
        return minor_to_str(obj.total_debit_minor)

    def get_total_credit(self, obj: JournalEntry) -> str:
        return minor_to_str(obj.total_credit_minor)


class ManualJournalLineInputSerializer(serializers.Serializer):
    account_id = serializers.UUIDField()
    debit_amount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    credit_amount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.00'), default=Decimal('0.00'))
    description = serializers.CharField(required=False, allow_blank=True, default='')
    party_type = serializers.ChoiceField(choices=[('customer', 'Customer'), ('supplier', 'Supplier')], required=False, allow_blank=True, default='')
    party_id = serializers.UUIDField(required=False, allow_null=True, default=None)


class CreateManualJournalSerializer(serializers.Serializer):
    entry_date = serializers.DateField()
    reference = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    memo = serializers.CharField()
    post_immediately = serializers.BooleanField(default=True)
    allow_soft_closed_override = serializers.BooleanField(default=False)
    idempotency_key = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')
    lines = ManualJournalLineInputSerializer(many=True, min_length=2)


class ReverseJournalSerializer(serializers.Serializer):
    reversal_date = serializers.DateField()
    reason = serializers.CharField()
    allow_soft_closed_override = serializers.BooleanField(default=False)


class CreateCashBankAccountSerializer(serializers.Serializer):
    account_name = serializers.CharField(max_length=160)
    account_kind = serializers.ChoiceField(choices=CashBankAccount.AccountKind.choices)
    bank_name = serializers.CharField(max_length=140, required=False, allow_blank=True, default='')
    account_number_masked = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    ifsc_code = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    gl_account_id = serializers.UUIDField()
    is_default = serializers.BooleanField(default=False)


class BankStatementLineSerializer(serializers.ModelSerializer):
    matched_journal_number = serializers.SerializerMethodField()
    amount = serializers.SerializerMethodField()

    class Meta:
        model = BankStatementLine
        fields = (
            'id', 'tenant_id', 'bank_account_id', 'statement_date', 'description',
            'reference', 'direction', 'amount_minor', 'amount', 'status',
            'matched_journal_id', 'matched_journal_number', 'matched_at', 'created_at',
        )

    def get_matched_journal_number(self, obj) -> str | None:
        return obj.matched_journal.journal_number if obj.matched_journal else None

    def get_amount(self, obj: BankStatementLine) -> str:
        return minor_to_str(obj.amount_minor)


class CreateStatementLineSerializer(serializers.Serializer):
    bank_account_id = serializers.UUIDField()
    statement_date = serializers.DateField()
    description = serializers.CharField(max_length=255)
    reference = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    direction = serializers.ChoiceField(choices=BankStatementLine.Direction.choices)
    amount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.01'))


class ExpenseVoucherSerializer(serializers.ModelSerializer):
    category_account_code = serializers.CharField(source='category_account.code', read_only=True)
    category_account_name = serializers.CharField(source='category_account.name', read_only=True)
    payment_account_name = serializers.SerializerMethodField()
    posted_journal_number = serializers.SerializerMethodField()
    taxable_amount = serializers.SerializerMethodField()
    cgst_amount = serializers.SerializerMethodField()
    sgst_amount = serializers.SerializerMethodField()
    igst_amount = serializers.SerializerMethodField()
    total_amount = serializers.SerializerMethodField()

    class Meta:
        model = ExpenseVoucher
        fields = (
            'id', 'tenant_id', 'voucher_number', 'expense_date', 'category_account_id',
            'category_account_code', 'category_account_name', 'vendor_name', 'vendor_gstin',
            'supplier_id', 'description', 'supply_type', 'gst_rate', 'tax_eligible_for_itc',
            'taxable_minor', 'cgst_minor', 'sgst_minor', 'igst_minor', 'total_minor',
            'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'total_amount',
            'settlement_mode', 'payment_account_id', 'payment_account_name', 'status',
            'posted_journal_id', 'posted_journal_number', 'created_by_name',
            'approved_by_name', 'created_at', 'updated_at',
        )

    def get_payment_account_name(self, obj) -> str | None:
        return obj.payment_account.account_name if obj.payment_account else None

    def get_posted_journal_number(self, obj) -> str | None:
        return obj.posted_journal.journal_number if obj.posted_journal else None

    def get_taxable_amount(self, obj: ExpenseVoucher) -> str:
        return minor_to_str(obj.taxable_minor)

    def get_cgst_amount(self, obj: ExpenseVoucher) -> str:
        return minor_to_str(obj.cgst_minor)

    def get_sgst_amount(self, obj: ExpenseVoucher) -> str:
        return minor_to_str(obj.sgst_minor)

    def get_igst_amount(self, obj: ExpenseVoucher) -> str:
        return minor_to_str(obj.igst_minor)

    def get_total_amount(self, obj: ExpenseVoucher) -> str:
        return minor_to_str(obj.total_minor)


class CreateExpenseVoucherSerializer(serializers.Serializer):
    expense_date = serializers.DateField()
    category_account_id = serializers.UUIDField()
    vendor_name = serializers.CharField(max_length=200)
    vendor_gstin = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    supplier_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    description = serializers.CharField()
    supply_type = serializers.ChoiceField(choices=[('intra_state', 'Intra-State'), ('inter_state', 'Inter-State')], default='intra_state')
    taxable_amount = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal('0.01'))
    gst_rate = serializers.IntegerField(min_value=0, max_value=28, default=18)
    tax_eligible_for_itc = serializers.BooleanField(default=True)
    settlement_mode = serializers.ChoiceField(choices=ExpenseVoucher.SettlementMode.choices, default=ExpenseVoucher.SettlementMode.PAID_IMMEDIATELY)
    payment_account_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    post_immediately = serializers.BooleanField(default=True)
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')

    def validate_vendor_gstin(self, value: str) -> str:
        clean = str(value or '').strip().upper()
        if clean and not _GSTIN_RE.match(clean):
            raise serializers.ValidationError('Invalid 15-character vendor GSTIN format.')
        return clean
