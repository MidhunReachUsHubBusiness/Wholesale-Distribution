from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.core.services import next_document_number
from apps.inventory.services import to_minor
from apps.tenancy.models import Tenant
from shared.exceptions import AppBaseException

from .models import (
    CashBankAccount,
    FiscalPeriod,
    JournalEntry,
    JournalLine,
    LedgerAccount,
)

# 28-account Indian Wholesale Standard Chart of Accounts
DEFAULT_COA_SPEC: tuple[dict, ...] = (
    # Assets (1xxx)
    {'code': '1010', 'name': 'Cash in Hand', 'account_type': 'asset', 'sub_type': 'cash_and_bank', 'normal_balance': 'debit', 'system_key': 'cash_in_hand', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '1020', 'name': 'Primary Bank Account', 'account_type': 'asset', 'sub_type': 'cash_and_bank', 'normal_balance': 'debit', 'system_key': 'primary_bank', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '1100', 'name': 'Accounts Receivable', 'account_type': 'asset', 'sub_type': 'accounts_receivable', 'normal_balance': 'debit', 'system_key': 'accounts_receivable', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '1200', 'name': 'Inventory Asset', 'account_type': 'asset', 'sub_type': 'inventory_asset', 'normal_balance': 'debit', 'system_key': 'inventory_asset', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '1310', 'name': 'Input CGST Receivable', 'account_type': 'asset', 'sub_type': 'input_tax_credit', 'normal_balance': 'debit', 'system_key': 'input_cgst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '1320', 'name': 'Input SGST Receivable', 'account_type': 'asset', 'sub_type': 'input_tax_credit', 'normal_balance': 'debit', 'system_key': 'input_sgst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '1330', 'name': 'Input IGST Receivable', 'account_type': 'asset', 'sub_type': 'input_tax_credit', 'normal_balance': 'debit', 'system_key': 'input_igst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '1400', 'name': 'Prepaid Expenses & Advances', 'account_type': 'asset', 'sub_type': 'other_current_asset', 'normal_balance': 'debit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '1500', 'name': 'Warehouse & Logistics Equipment', 'account_type': 'asset', 'sub_type': 'fixed_asset', 'normal_balance': 'debit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    # Liabilities (2xxx)
    {'code': '2100', 'name': 'Accounts Payable', 'account_type': 'liability', 'sub_type': 'accounts_payable', 'normal_balance': 'credit', 'system_key': 'accounts_payable', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '2110', 'name': 'GRN Clearing (Unbilled Purchases)', 'account_type': 'liability', 'sub_type': 'grn_clearing', 'normal_balance': 'credit', 'system_key': 'grn_clearing', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '2210', 'name': 'Output CGST Payable', 'account_type': 'liability', 'sub_type': 'output_tax_payable', 'normal_balance': 'credit', 'system_key': 'output_cgst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '2220', 'name': 'Output SGST Payable', 'account_type': 'liability', 'sub_type': 'output_tax_payable', 'normal_balance': 'credit', 'system_key': 'output_sgst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '2230', 'name': 'Output IGST Payable', 'account_type': 'liability', 'sub_type': 'output_tax_payable', 'normal_balance': 'credit', 'system_key': 'output_igst', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '2300', 'name': 'Accrued Liabilities & Statutory Dues', 'account_type': 'liability', 'sub_type': 'other_current_liability', 'normal_balance': 'credit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    # Equity (3xxx)
    {'code': '3100', 'name': 'Owner Capital Account', 'account_type': 'equity', 'sub_type': 'owner_equity', 'normal_balance': 'credit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '3200', 'name': 'Retained Earnings', 'account_type': 'equity', 'sub_type': 'retained_earnings', 'normal_balance': 'credit', 'system_key': 'retained_earnings', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '3300', 'name': 'Opening Balance Equity', 'account_type': 'equity', 'sub_type': 'opening_balance_equity', 'normal_balance': 'credit', 'system_key': 'opening_balance_equity', 'is_system_control': True, 'allow_direct_posting': True},
    # Revenue (4xxx)
    {'code': '4100', 'name': 'Wholesale Sales Revenue', 'account_type': 'revenue', 'sub_type': 'sales_revenue', 'normal_balance': 'credit', 'system_key': 'sales_revenue', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '4150', 'name': 'Sales Returns & Allowances', 'account_type': 'revenue', 'sub_type': 'sales_returns_contra', 'normal_balance': 'debit', 'system_key': 'sales_returns_allowance', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '4200', 'name': 'Shipping & Handling Charges Income', 'account_type': 'revenue', 'sub_type': 'other_income', 'normal_balance': 'credit', 'system_key': 'other_shipping_charges_income', 'is_system_control': True, 'allow_direct_posting': True},
    # Expenses (5xxx)
    {'code': '5100', 'name': 'Cost of Goods Sold', 'account_type': 'expense', 'sub_type': 'cogs', 'normal_balance': 'debit', 'system_key': 'cogs', 'is_system_control': True, 'allow_direct_posting': False},
    {'code': '5150', 'name': 'Inventory Shrinkage & Adjustment', 'account_type': 'expense', 'sub_type': 'inventory_adjustment', 'normal_balance': 'debit', 'system_key': 'inventory_shrinkage_adjustment', 'is_system_control': True, 'allow_direct_posting': True},
    {'code': '5160', 'name': 'Damaged Inventory Loss', 'account_type': 'expense', 'sub_type': 'inventory_adjustment', 'normal_balance': 'debit', 'system_key': 'damaged_inventory_loss', 'is_system_control': True, 'allow_direct_posting': True},
    {'code': '5170', 'name': 'Purchase Price Variance', 'account_type': 'expense', 'sub_type': 'inventory_adjustment', 'normal_balance': 'debit', 'system_key': 'purchase_price_variance', 'is_system_control': True, 'allow_direct_posting': True},
    {'code': '5180', 'name': 'Warranty & Replacement Expense', 'account_type': 'expense', 'sub_type': 'operating_expense', 'normal_balance': 'debit', 'system_key': 'warranty_replacement_expense', 'is_system_control': True, 'allow_direct_posting': True},
    {'code': '5200', 'name': 'Freight, Warehouse & Logistics Expenses', 'account_type': 'expense', 'sub_type': 'operating_expense', 'normal_balance': 'debit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '5210', 'name': 'Office, Rent, Utilities & Salaries', 'account_type': 'expense', 'sub_type': 'operating_expense', 'normal_balance': 'debit', 'system_key': '', 'is_system_control': False, 'allow_direct_posting': True},
    {'code': '5900', 'name': 'Rounding Adjustment', 'account_type': 'expense', 'sub_type': 'rounding_adjustment', 'normal_balance': 'debit', 'system_key': 'rounding_adjustment', 'is_system_control': True, 'allow_direct_posting': False},
)


def minor_to_str(minor: int) -> str:
    sign = '-' if minor < 0 else ''
    abs_val = abs(int(minor))
    return f'{sign}{abs_val // 100}.{abs_val % 100:02d}'


def str_to_minor(raw: str | Decimal | int | float) -> int:
    return to_minor(raw)


@transaction.atomic
def ensure_coa_and_periods_bootstrapped(tenant: Tenant) -> dict[str, LedgerAccount]:
    existing_by_code = {
        a.code: a for a in LedgerAccount.objects.filter(tenant=tenant)
    }
    missing = [
        LedgerAccount(
            tenant=tenant,
            code=spec['code'],
            name=spec['name'],
            account_type=spec['account_type'],
            sub_type=spec['sub_type'],
            normal_balance=spec['normal_balance'],
            system_key=spec['system_key'],
            is_system_control=spec['is_system_control'],
            allow_direct_posting=spec['allow_direct_posting'],
            is_active=True,
        )
        for spec in DEFAULT_COA_SPEC
        if spec['code'] not in existing_by_code
    ]
    if missing:
        LedgerAccount.objects.bulk_create(missing, ignore_conflicts=True)
        existing_by_code = {
            a.code: a for a in LedgerAccount.objects.filter(tenant=tenant)
        }

    accounts_by_key = {
        a.system_key: a for a in existing_by_code.values() if a.system_key
    }

    if not CashBankAccount.objects.filter(tenant=tenant).exists():
        CashBankAccount.objects.bulk_create([
            CashBankAccount(
                tenant=tenant,
                account_name='Primary Business Bank',
                account_kind=CashBankAccount.AccountKind.BANK,
                bank_name='HDFC Corporate',
                account_number_masked='•••• 4021',
                ifsc_code='HDFC0000102',
                gl_account=accounts_by_key['primary_bank'],
                is_default=True,
            ),
            CashBankAccount(
                tenant=tenant,
                account_name='Petty Cash Drawer',
                account_kind=CashBankAccount.AccountKind.CASH,
                gl_account=accounts_by_key['cash_in_hand'],
                is_default=False,
            ),
        ])

    resolve_period_for_date(tenant, timezone.localdate())
    return accounts_by_key


def _month_end(year: int, month: int) -> date:
    if month == 12:
        return date(year, 12, 31)
    from datetime import timedelta
    return date(year, month + 1, 1) - timedelta(days=1)


@transaction.atomic
def resolve_period_for_date(tenant: Tenant, entry_date: date) -> FiscalPeriod:
    existing = FiscalPeriod.objects.filter(
        tenant=tenant,
        start_date__lte=entry_date,
        end_date__gte=entry_date,
    ).first()
    if existing is not None:
        return existing

    # Auto-provision all 12 monthly fiscal periods for this FY (Apr-Mar or Jan-Dec)
    fy_apr = (tenant.financial_year_start or 'April').strip().lower().startswith('apr')
    if fy_apr:
        fy_start_year = entry_date.year if entry_date.month >= 4 else entry_date.year - 1
        fy_label = f'FY {fy_start_year}-{str(fy_start_year + 1)[-2:]}'
        months = [(fy_start_year, m) for m in range(4, 13)] + [(fy_start_year + 1, m) for m in range(1, 4)]
    else:
        fy_label = f'FY {entry_date.year}'
        months = [(entry_date.year, m) for m in range(1, 13)]

    existing_codes = set(FiscalPeriod.objects.filter(tenant=tenant).values_list('code', flat=True))
    to_create = []
    for y, m in months:
        code = f'{y:04d}-{m:02d}'
        if code in existing_codes:
            continue
        s_dt = date(y, m, 1)
        e_dt = _month_end(y, m)
        to_create.append(
            FiscalPeriod(
                tenant=tenant,
                code=code,
                fiscal_year_label=fy_label,
                name=s_dt.strftime('%b %Y'),
                start_date=s_dt,
                end_date=e_dt,
                status=FiscalPeriod.Status.OPEN,
            )
        )
    if to_create:
        FiscalPeriod.objects.bulk_create(to_create, ignore_conflicts=True)
    return FiscalPeriod.objects.get(tenant=tenant, start_date__lte=entry_date, end_date__gte=entry_date)


def assert_period_allows_posting(
    period: FiscalPeriod,
    *,
    allow_soft_closed_override: bool = False,
    has_period_override_perm: bool = False,
) -> None:
    if period.status == FiscalPeriod.Status.CLOSED:
        raise AppBaseException(
            f'Accounting period "{period.name}" is closed; postings and reversals are locked.',
            code='PERIOD_CLOSED',
            status_code=409,
        )
    if period.status == FiscalPeriod.Status.SOFT_CLOSED and not (
        allow_soft_closed_override and has_period_override_perm
    ):
        raise AppBaseException(
            f'Accounting period "{period.name}" is soft-closed; period override permission is required.',
            code='PERIOD_SOFT_CLOSED',
            status_code=409,
        )


def _validate_journal_lines(tenant: Tenant, lines: list[dict], *, enforce_direct_post_rule: bool = False) -> tuple[int, int]:
    if len(lines) < 2:
        raise AppBaseException('A journal entry requires at least two lines (debit & credit).', code='INSUFFICIENT_LINES', status_code=400)

    total_dr = 0
    total_cr = 0
    for idx, line in enumerate(lines, start=1):
        acc: LedgerAccount = line['account']
        if acc.tenant_id != tenant.id or not acc.is_active:
            raise AppBaseException(f'Line {idx}: Ledger account "{acc.code}" is inactive or invalid.', code='INVALID_ACCOUNT', status_code=400)
        if enforce_direct_post_rule and not acc.allow_direct_posting:
            raise AppBaseException(
                f'Account {acc.code} ({acc.name}) is a system control account and cannot accept direct manual entries.',
                code='SYSTEM_CONTROL_ACCOUNT_PROTECTED',
                status_code=400,
            )
        dr = int(line.get('debit_minor') or 0)
        cr = int(line.get('credit_minor') or 0)
        if dr < 0 or cr < 0 or (dr > 0 and cr > 0) or (dr == 0 and cr == 0):
            raise AppBaseException(
                f'Line {idx}: Exactly one of debit or credit must be positive.',
                code='INVALID_JOURNAL_LINE',
                status_code=400,
            )
        total_dr += dr
        total_cr += cr

    if total_dr <= 0 or total_dr != total_cr:
        raise AppBaseException(
            f'Unbalanced journal: Total Debits ({minor_to_str(total_dr)}) must equal Total Credits ({minor_to_str(total_cr)}) and be positive.',
            code='UNBALANCED_JOURNAL',
            status_code=400,
        )
    return total_dr, total_cr


@transaction.atomic
def create_journal_entry(
    *,
    tenant: Tenant,
    entry_date: date,
    entry_kind: str,
    memo: str,
    lines: list[dict],
    source_event_type: str = 'manual',
    source_event_id: str = '',
    source_document_number: str = '',
    reference: str = '',
    idempotency_key: str = '',
    post_immediately: bool = True,
    allow_soft_closed_override: bool = False,
    has_period_override_perm: bool = False,
    enforce_direct_post_rule: bool = False,
    reversed_journal: JournalEntry | None = None,
    reversal_reason: str = '',
    actor_name: str = 'System',
) -> JournalEntry:
    ensure_coa_and_periods_bootstrapped(tenant)
    if idempotency_key:
        existing = JournalEntry.objects.filter(tenant=tenant, idempotency_key=idempotency_key).first()
        if existing is not None:
            return existing

    period = resolve_period_for_date(tenant, entry_date)
    if post_immediately:
        assert_period_allows_posting(
            period,
            allow_soft_closed_override=allow_soft_closed_override,
            has_period_override_perm=has_period_override_perm,
        )

    total_dr, total_cr = _validate_journal_lines(
        tenant,
        lines,
        enforce_direct_post_rule=enforce_direct_post_rule,
    )
    now_iso = timezone.now().isoformat()
    audit = [
        {'id': f'aud-1', 'action': 'created', 'actorName': actor_name, 'details': memo, 'timestamp': now_iso}
    ]
    if post_immediately:
        audit.append({'id': f'aud-2', 'action': 'posted', 'actorName': actor_name, 'details': f'Posted balanced JE ({minor_to_str(total_dr)}).', 'timestamp': now_iso})

    je = JournalEntry.objects.create(
        tenant=tenant,
        journal_number=next_document_number(tenant, 'JE', entry_date),
        entry_date=entry_date,
        period=period,
        status=JournalEntry.Status.POSTED if post_immediately else JournalEntry.Status.DRAFT,
        entry_kind=entry_kind,
        reference=reference,
        memo=memo,
        source_event_type=source_event_type,
        source_event_id=str(source_event_id or ''),
        source_document_number=source_document_number,
        idempotency_key=idempotency_key,
        reversed_journal=reversed_journal,
        reversal_reason=reversal_reason,
        total_debit_minor=total_dr,
        total_credit_minor=total_cr,
        currency=tenant.currency or 'INR',
        audit_trail=audit,
        created_by_name=actor_name,
        posted_by_name=actor_name if post_immediately else '',
        posted_at=timezone.now() if post_immediately else None,
    )
    for idx, line in enumerate(lines, start=1):
        JournalLine.objects.create(
            journal=je,
            line_number=idx,
            account=line['account'],
            debit_minor=int(line.get('debit_minor') or 0),
            credit_minor=int(line.get('credit_minor') or 0),
            description=str(line.get('description') or ''),
            party_type=str(line.get('party_type') or ''),
            party_id=line.get('party_id'),
            party_name=str(line.get('party_name') or ''),
        )
    return je


@transaction.atomic
def post_draft_journal(
    *,
    journal: JournalEntry,
    actor_name: str,
    allow_soft_closed_override: bool = False,
    has_period_override_perm: bool = False,
) -> JournalEntry:
    je = JournalEntry.objects.select_for_update().filter(id=journal.id).prefetch_related('lines__account').first()
    if je is None:
        raise AppBaseException('Journal entry not found.', code='JOURNAL_NOT_FOUND', status_code=404)
    if je.status != JournalEntry.Status.DRAFT:
        raise AppBaseException(f'Journal "{je.journal_number}" is already {je.status} and cannot be re-posted.', code='JOURNAL_IMMUTABLE', status_code=409)

    assert_period_allows_posting(
        je.period,
        allow_soft_closed_override=allow_soft_closed_override,
        has_period_override_perm=has_period_override_perm,
    )
    lines = [
        {'account': l.account, 'debit_minor': l.debit_minor, 'credit_minor': l.credit_minor}
        for l in je.lines.all()
    ]
    total_dr, total_cr = _validate_journal_lines(je.tenant, lines, enforce_direct_post_rule=False)
    je.total_debit_minor = total_dr
    je.total_credit_minor = total_cr
    je.status = JournalEntry.Status.POSTED
    je.posted_by_name = actor_name
    je.posted_at = timezone.now()
    trail = list(je.audit_trail or [])
    trail.append({'id': f'aud-{len(trail) + 1}', 'action': 'posted', 'actorName': actor_name, 'details': 'Posted draft journal.', 'timestamp': timezone.now().isoformat()})
    je.audit_trail = trail
    je.save()
    return je


@transaction.atomic
def reverse_posted_journal(
    *,
    journal: JournalEntry,
    reversal_date: date,
    reason: str,
    actor_name: str,
    allow_soft_closed_override: bool = False,
    has_period_override_perm: bool = False,
) -> JournalEntry:
    orig = JournalEntry.objects.select_for_update().filter(id=journal.id).prefetch_related('lines__account').first()
    if orig is None:
        raise AppBaseException('Journal entry not found.', code='JOURNAL_NOT_FOUND', status_code=404)
    if orig.status != JournalEntry.Status.POSTED:
        raise AppBaseException(
            f'Journal "{orig.journal_number}" has status "{orig.status}" and cannot be reversed.',
            code='JOURNAL_CANNOT_BE_REVERSED',
            status_code=409,
        )

    rev_lines = [
        {
            'account': line.account,
            'debit_minor': line.credit_minor,
            'credit_minor': line.debit_minor,
            'description': f'Reversal: {line.description}' if line.description else f'Reversal of {orig.journal_number}',
            'party_type': line.party_type,
            'party_id': line.party_id,
            'party_name': line.party_name,
        }
        for line in orig.lines.all()
    ]
    rev_je = create_journal_entry(
        tenant=orig.tenant,
        entry_date=reversal_date,
        entry_kind=JournalEntry.EntryKind.REVERSAL,
        memo=f'Reversal of {orig.journal_number}: {reason}',
        lines=rev_lines,
        source_event_type='journal_reversal',
        source_event_id=str(orig.id),
        source_document_number=orig.journal_number,
        reference=orig.reference or orig.journal_number,
        idempotency_key=f'rev:{orig.id}',
        post_immediately=True,
        allow_soft_closed_override=allow_soft_closed_override,
        has_period_override_perm=has_period_override_perm,
        enforce_direct_post_rule=False,
        reversed_journal=orig,
        reversal_reason=reason,
        actor_name=actor_name,
    )

    orig.status = JournalEntry.Status.REVERSED
    trail = list(orig.audit_trail or [])
    trail.append({'id': f'aud-{len(trail) + 1}', 'action': 'reversed', 'actorName': actor_name, 'details': f'Reversed by {rev_je.journal_number}: {reason}', 'timestamp': timezone.now().isoformat()})
    orig.audit_trail = trail
    orig.save(update_fields=['status', 'audit_trail', 'updated_at'])
    return rev_je


# ---------------- Domain Accounting Event Postings ----------------

def post_grn_journal(grn, actor_name: str) -> JournalEntry | None:
    coa = ensure_coa_and_periods_bootstrapped(grn.tenant)
    total_minor = sum(
        int((Decimal(str(it.accepted_quantity)) * Decimal(to_minor(it.unit_cost))).to_integral_value())
        for it in grn.items.all()
        if it.accepted_quantity > 0
    )
    if total_minor <= 0:
        return None
    lines = [
        {
            'account': coa['inventory_asset'],
            'debit_minor': total_minor,
            'credit_minor': 0,
            'description': f'Inventory receipt on {grn.grn_number} ({grn.purchase_order.po_number})',
        },
        {
            'account': coa['grn_clearing'],
            'debit_minor': 0,
            'credit_minor': total_minor,
            'description': f'Unbilled GRN clearing for {grn.supplier.name}',
            'party_type': 'supplier',
            'party_id': grn.supplier_id,
            'party_name': grn.supplier.name,
        },
    ]
    return create_journal_entry(
        tenant=grn.tenant,
        entry_date=grn.received_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'GRN Receipt {grn.grn_number} from {grn.supplier.name}',
        lines=lines,
        source_event_type='grn_receipt',
        source_event_id=str(grn.id),
        source_document_number=grn.grn_number,
        idempotency_key=f'grn:{grn.id}',
        actor_name=actor_name,
    )


def post_purchase_bill_journal(bill, actor_name: str) -> JournalEntry:
    coa = ensure_coa_and_periods_bootstrapped(bill.tenant)
    taxable_minor = to_minor(bill.taxable_value) + to_minor(bill.additional_charges)
    cgst_minor = to_minor(bill.cgst_total)
    sgst_minor = to_minor(bill.sgst_total)
    igst_minor = to_minor(bill.igst_total)
    round_minor = to_minor(bill.round_off)
    grand_minor = to_minor(bill.grand_total)

    lines = [
        {
            'account': coa['grn_clearing'],
            'debit_minor': taxable_minor,
            'credit_minor': 0,
            'description': f'Clear GRN clearing for {bill.bill_number}',
            'party_type': 'supplier',
            'party_id': bill.supplier_id,
            'party_name': bill.supplier.name,
        },
    ]
    if cgst_minor > 0:
        lines.append({'account': coa['input_cgst'], 'debit_minor': cgst_minor, 'credit_minor': 0, 'description': f'Input CGST on {bill.bill_number}'})
    if sgst_minor > 0:
        lines.append({'account': coa['input_sgst'], 'debit_minor': sgst_minor, 'credit_minor': 0, 'description': f'Input SGST on {bill.bill_number}'})
    if igst_minor > 0:
        lines.append({'account': coa['input_igst'], 'debit_minor': igst_minor, 'credit_minor': 0, 'description': f'Input IGST on {bill.bill_number}'})

    if round_minor > 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': round_minor, 'credit_minor': 0, 'description': 'Bill round-off'})
    elif round_minor < 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': 0, 'credit_minor': abs(round_minor), 'description': 'Bill round-off'})

    lines.append(
        {
            'account': coa['accounts_payable'],
            'debit_minor': 0,
            'credit_minor': grand_minor,
            'description': f'Supplier payable ({bill.supplier_invoice_number})',
            'party_type': 'supplier',
            'party_id': bill.supplier_id,
            'party_name': bill.supplier.name,
        }
    )
    return create_journal_entry(
        tenant=bill.tenant,
        entry_date=bill.supplier_invoice_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Purchase Bill {bill.bill_number} from {bill.supplier.name}',
        lines=lines,
        source_event_type='purchase_bill',
        source_event_id=str(bill.id),
        source_document_number=bill.bill_number,
        idempotency_key=f'bill:{bill.id}',
        actor_name=actor_name,
    )


def post_sales_invoice_journal(inv, actor_name: str) -> JournalEntry:
    coa = ensure_coa_and_periods_bootstrapped(inv.tenant)
    taxable_minor = to_minor(inv.taxable_value)
    charges_minor = to_minor(inv.additional_charges)
    cgst_minor = to_minor(inv.cgst_total)
    sgst_minor = to_minor(inv.sgst_total)
    igst_minor = to_minor(inv.igst_total)
    round_minor = to_minor(inv.round_off)
    grand_minor = to_minor(inv.grand_total)

    lines = [
        {
            'account': coa['accounts_receivable'],
            'debit_minor': grand_minor,
            'credit_minor': 0,
            'description': f'Customer receivable {inv.invoice_number}',
            'party_type': 'customer',
            'party_id': inv.customer_id,
            'party_name': inv.customer.name,
        },
        {
            'account': coa['sales_revenue'],
            'debit_minor': 0,
            'credit_minor': taxable_minor,
            'description': f'Sales revenue {inv.invoice_number}',
            'party_type': 'customer',
            'party_id': inv.customer_id,
            'party_name': inv.customer.name,
        },
    ]
    if charges_minor > 0:
        lines.append({'account': coa['other_shipping_charges_income'], 'debit_minor': 0, 'credit_minor': charges_minor, 'description': 'Shipping & additional charges'})
    if cgst_minor > 0:
        lines.append({'account': coa['output_cgst'], 'debit_minor': 0, 'credit_minor': cgst_minor, 'description': f'Output CGST on {inv.invoice_number}'})
    if sgst_minor > 0:
        lines.append({'account': coa['output_sgst'], 'debit_minor': 0, 'credit_minor': sgst_minor, 'description': f'Output SGST on {inv.invoice_number}'})
    if igst_minor > 0:
        lines.append({'account': coa['output_igst'], 'debit_minor': 0, 'credit_minor': igst_minor, 'description': f'Output IGST on {inv.invoice_number}'})
    if round_minor > 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': 0, 'credit_minor': round_minor, 'description': 'Invoice round-off'})
    elif round_minor < 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': abs(round_minor), 'credit_minor': 0, 'description': 'Invoice round-off'})

    return create_journal_entry(
        tenant=inv.tenant,
        entry_date=inv.invoice_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Sales Invoice {inv.invoice_number} to {inv.customer.name}',
        lines=lines,
        source_event_type='sales_invoice',
        source_event_id=str(inv.id),
        source_document_number=inv.invoice_number,
        idempotency_key=f'inv:{inv.id}',
        actor_name=actor_name,
    )


def post_dispatch_cogs_journal(dispatch, total_cogs_minor: int, actor_name: str, *, is_replacement: bool = False) -> JournalEntry | None:
    if total_cogs_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(dispatch.tenant)
    debit_acc = coa['warranty_replacement_expense'] if is_replacement else coa['cogs']
    lines = [
        {
            'account': debit_acc,
            'debit_minor': total_cogs_minor,
            'credit_minor': 0,
            'description': f'{"Warranty replacement" if is_replacement else "COGS"} for {dispatch.shipment_number}',
        },
        {
            'account': coa['inventory_asset'],
            'debit_minor': 0,
            'credit_minor': total_cogs_minor,
            'description': f'Inventory dispatched on {dispatch.dispatch_number}',
        },
    ]
    return create_journal_entry(
        tenant=dispatch.tenant,
        entry_date=dispatch.dispatch_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Dispatch COGS {dispatch.shipment_number} ({dispatch.sales_order.order_number})',
        lines=lines,
        source_event_type='dispatch_cogs',
        source_event_id=str(dispatch.id),
        source_document_number=dispatch.shipment_number,
        idempotency_key=f'dispatch:{dispatch.id}',
        actor_name=actor_name,
    )


def post_payment_journal(payment, actor_name: str) -> JournalEntry:
    coa = ensure_coa_and_periods_bootstrapped(payment.tenant)
    bank_acc = coa['cash_in_hand'] if payment.payment_method == 'Cash' else coa['primary_bank']
    if payment.payment_account_id:
        cb = CashBankAccount.objects.filter(id=payment.payment_account_id, tenant=payment.tenant).select_related('gl_account').first()
        if cb:
            bank_acc = cb.gl_account
    amt_minor = to_minor(payment.amount)

    if payment.direction == 'inbound_customer':
        lines = [
            {'account': bank_acc, 'debit_minor': amt_minor, 'credit_minor': 0, 'description': f'Customer payment {payment.payment_reference}'},
            {
                'account': coa['accounts_receivable'],
                'debit_minor': 0,
                'credit_minor': amt_minor,
                'description': f'Settle {payment.document_number}',
                'party_type': 'customer',
                'party_id': payment.customer_id,
                'party_name': payment.party_name,
            },
        ]
        ev_type = 'customer_payment'
    else:
        lines = [
            {
                'account': coa['accounts_payable'],
                'debit_minor': amt_minor,
                'credit_minor': 0,
                'description': f'Settle {payment.document_number}',
                'party_type': 'supplier',
                'party_id': payment.supplier_id,
                'party_name': payment.party_name,
            },
            {'account': bank_acc, 'debit_minor': 0, 'credit_minor': amt_minor, 'description': f'Supplier payment {payment.payment_reference}'},
        ]
        ev_type = 'supplier_payment'

    return create_journal_entry(
        tenant=payment.tenant,
        entry_date=payment.payment_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Payment {payment.payment_reference} ({payment.document_number})',
        lines=lines,
        source_event_type=ev_type,
        source_event_id=str(payment.id),
        source_document_number=payment.payment_reference,
        idempotency_key=f'pay:{payment.id}',
        actor_name=actor_name,
    )


def post_credit_note_journal(cn, actor_name: str) -> JournalEntry | None:
    grand_minor = to_minor(cn.grand_total)
    if grand_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(cn.tenant)
    taxable_minor = to_minor(cn.taxable_value)
    cgst_minor = to_minor(cn.cgst_total)
    sgst_minor = to_minor(cn.sgst_total)
    igst_minor = to_minor(cn.igst_total)
    round_minor = to_minor(cn.round_off)

    lines = [
        {
            'account': coa['sales_returns_allowance'],
            'debit_minor': taxable_minor,
            'credit_minor': 0,
            'description': f'Credit note {cn.credit_note_number}',
            'party_type': 'customer',
            'party_id': cn.customer_id,
            'party_name': cn.customer.name,
        },
    ]
    if cgst_minor > 0:
        lines.append({'account': coa['output_cgst'], 'debit_minor': cgst_minor, 'credit_minor': 0, 'description': 'Output CGST reversal'})
    if sgst_minor > 0:
        lines.append({'account': coa['output_sgst'], 'debit_minor': sgst_minor, 'credit_minor': 0, 'description': 'Output SGST reversal'})
    if igst_minor > 0:
        lines.append({'account': coa['output_igst'], 'debit_minor': igst_minor, 'credit_minor': 0, 'description': 'Output IGST reversal'})
    if round_minor > 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': round_minor, 'credit_minor': 0, 'description': 'CN round-off'})
    elif round_minor < 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': 0, 'credit_minor': abs(round_minor), 'description': 'CN round-off'})

    lines.append(
        {
            'account': coa['accounts_receivable'],
            'debit_minor': 0,
            'credit_minor': grand_minor,
            'description': f'Reduce AR for {cn.credit_note_number}',
            'party_type': 'customer',
            'party_id': cn.customer_id,
            'party_name': cn.customer.name,
        }
    )
    return create_journal_entry(
        tenant=cn.tenant,
        entry_date=cn.issue_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Credit Note {cn.credit_note_number} for {cn.customer.name}',
        lines=lines,
        source_event_type='credit_note',
        source_event_id=str(cn.id),
        source_document_number=cn.credit_note_number,
        idempotency_key=f'cn:{cn.id}',
        actor_name=actor_name,
    )


def post_debit_note_journal(dn, actor_name: str) -> JournalEntry | None:
    grand_minor = to_minor(dn.grand_total)
    if grand_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(dn.tenant)
    taxable_minor = to_minor(dn.taxable_value)
    cgst_minor = to_minor(dn.cgst_total)
    sgst_minor = to_minor(dn.sgst_total)
    igst_minor = to_minor(dn.igst_total)
    round_minor = to_minor(dn.round_off)

    lines = [
        {
            'account': coa['accounts_payable'],
            'debit_minor': grand_minor,
            'credit_minor': 0,
            'description': f'Debit note {dn.debit_note_number}',
            'party_type': 'supplier',
            'party_id': dn.supplier_id,
            'party_name': dn.supplier.name,
        },
        {
            'account': coa['inventory_asset'],
            'debit_minor': 0,
            'credit_minor': taxable_minor,
            'description': f'Inventory returned ({dn.debit_note_number})',
        },
    ]
    if cgst_minor > 0:
        lines.append({'account': coa['input_cgst'], 'debit_minor': 0, 'credit_minor': cgst_minor, 'description': 'Input CGST reversal'})
    if sgst_minor > 0:
        lines.append({'account': coa['input_sgst'], 'debit_minor': 0, 'credit_minor': sgst_minor, 'description': 'Input SGST reversal'})
    if igst_minor > 0:
        lines.append({'account': coa['input_igst'], 'debit_minor': 0, 'credit_minor': igst_minor, 'description': 'Input IGST reversal'})
    if round_minor > 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': 0, 'credit_minor': round_minor, 'description': 'DN round-off'})
    elif round_minor < 0:
        lines.append({'account': coa['rounding_adjustment'], 'debit_minor': abs(round_minor), 'credit_minor': 0, 'description': 'DN round-off'})

    return create_journal_entry(
        tenant=dn.tenant,
        entry_date=dn.issue_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Debit Note {dn.debit_note_number} for {dn.supplier.name}',
        lines=lines,
        source_event_type='debit_note',
        source_event_id=str(dn.id),
        source_document_number=dn.debit_note_number,
        idempotency_key=f'dn:{dn.id}',
        actor_name=actor_name,
    )


def post_sales_return_inventory_journal(sr, wac_cost_minor: int, *, restocked: bool, actor_name: str) -> JournalEntry | None:
    if wac_cost_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(sr.tenant)
    debit_acc = coa['inventory_asset'] if restocked else coa['damaged_inventory_loss']
    lines = [
        {'account': debit_acc, 'debit_minor': wac_cost_minor, 'credit_minor': 0, 'description': f'Return stock {"restock" if restocked else "damaged"} ({sr.return_number})'},
        {'account': coa['cogs'], 'debit_minor': 0, 'credit_minor': wac_cost_minor, 'description': f'COGS reversal ({sr.return_number})'},
    ]
    return create_journal_entry(
        tenant=sr.tenant,
        entry_date=sr.return_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Sales Return Inventory {sr.return_number}',
        lines=lines,
        source_event_type='sales_return_inventory',
        source_event_id=f'{sr.id}:{"restock" if restocked else "damaged"}',
        source_document_number=sr.return_number,
        idempotency_key=f'sr-inv:{sr.id}:{"restock" if restocked else "damaged"}',
        actor_name=actor_name,
    )


def post_inventory_adjustment_journal(*, movement, reason: str, is_opening: bool = False) -> JournalEntry | None:
    cost_minor = int(movement.total_cost_minor or 0)
    if cost_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(movement.tenant)
    counter_acc = coa['opening_balance_equity'] if is_opening else (
        coa['damaged_inventory_loss'] if 'Damage' in reason else coa['inventory_shrinkage_adjustment']
    )
    if movement.quantity_delta >= 0:
        lines = [
            {'account': coa['inventory_asset'], 'debit_minor': cost_minor, 'credit_minor': 0, 'description': movement.notes},
            {'account': counter_acc, 'debit_minor': 0, 'credit_minor': cost_minor, 'description': movement.notes},
        ]
    else:
        lines = [
            {'account': counter_acc, 'debit_minor': cost_minor, 'credit_minor': 0, 'description': movement.notes},
            {'account': coa['inventory_asset'], 'debit_minor': 0, 'credit_minor': cost_minor, 'description': movement.notes},
        ]
    return create_journal_entry(
        tenant=movement.tenant,
        entry_date=movement.created_at.date() if movement.created_at else timezone.localdate(),
        entry_kind=JournalEntry.EntryKind.OPENING if is_opening else JournalEntry.EntryKind.AUTOMATED,
        memo=f'{"Opening Inventory" if is_opening else "Inventory Adjustment"} {movement.reference_number}',
        lines=lines,
        source_event_type='opening_balance' if is_opening else 'inventory_adjustment',
        source_event_id=str(movement.id),
        source_document_number=movement.reference_number,
        idempotency_key=f'mov:{movement.id}',
        actor_name=movement.performed_by_name,
    )


def post_party_opening_balance_journal(
    *,
    tenant: Tenant,
    party_type: str,
    party_id,
    party_name: str,
    opening_balance: Decimal,
    actor_name: str,
) -> JournalEntry | None:
    amt_minor = to_minor(opening_balance)
    if amt_minor <= 0:
        return None
    coa = ensure_coa_and_periods_bootstrapped(tenant)
    if party_type == 'customer':
        lines = [
            {
                'account': coa['accounts_receivable'],
                'debit_minor': amt_minor,
                'credit_minor': 0,
                'description': f'Opening AR balance for {party_name}',
                'party_type': 'customer',
                'party_id': party_id,
                'party_name': party_name,
            },
            {
                'account': coa['opening_balance_equity'],
                'debit_minor': 0,
                'credit_minor': amt_minor,
                'description': f'Opening equity offset for {party_name}',
            },
        ]
    else:
        lines = [
            {
                'account': coa['opening_balance_equity'],
                'debit_minor': amt_minor,
                'credit_minor': 0,
                'description': f'Opening equity offset for {party_name}',
            },
            {
                'account': coa['accounts_payable'],
                'debit_minor': 0,
                'credit_minor': amt_minor,
                'description': f'Opening AP balance for {party_name}',
                'party_type': 'supplier',
                'party_id': party_id,
                'party_name': party_name,
            },
        ]
    return create_journal_entry(
        tenant=tenant,
        entry_date=timezone.localdate(),
        entry_kind=JournalEntry.EntryKind.OPENING,
        memo=f'Opening {party_type.upper()} balance: {party_name}',
        lines=lines,
        source_event_type='opening_balance',
        source_event_id=f'{party_type}:{party_id}',
        source_document_number=str(party_name)[:40],
        idempotency_key=f'party-open:{party_type}:{party_id}',
        actor_name=actor_name,
    )


def post_expense_voucher_journal(exp, actor_name: str) -> JournalEntry:
    coa = ensure_coa_and_periods_bootstrapped(exp.tenant)
    tax_minor = exp.cgst_minor + exp.sgst_minor + exp.igst_minor
    itc_ok = exp.tax_eligible_for_itc and exp.tenant.tax_registration_type == Tenant.TaxRegime.REGULAR_GST
    lines = []

    if itc_ok and tax_minor > 0:
        lines.append({'account': exp.category_account, 'debit_minor': exp.taxable_minor, 'credit_minor': 0, 'description': exp.description})
        if exp.cgst_minor > 0:
            lines.append({'account': coa['input_cgst'], 'debit_minor': exp.cgst_minor, 'credit_minor': 0, 'description': f'Input CGST on {exp.voucher_number}'})
        if exp.sgst_minor > 0:
            lines.append({'account': coa['input_sgst'], 'debit_minor': exp.sgst_minor, 'credit_minor': 0, 'description': f'Input SGST on {exp.voucher_number}'})
        if exp.igst_minor > 0:
            lines.append({'account': coa['input_igst'], 'debit_minor': exp.igst_minor, 'credit_minor': 0, 'description': f'Input IGST on {exp.voucher_number}'})
    else:
        lines.append({'account': exp.category_account, 'debit_minor': exp.total_minor, 'credit_minor': 0, 'description': f'{exp.description} (incl. non-creditable tax)'})

    if exp.settlement_mode == exp.SettlementMode.PAID_IMMEDIATELY:
        credit_acc = exp.payment_account.gl_account if exp.payment_account else coa['primary_bank']
        lines.append({'account': credit_acc, 'debit_minor': 0, 'credit_minor': exp.total_minor, 'description': f'Paid {exp.voucher_number}'})
    else:
        lines.append({
            'account': coa['accounts_payable'],
            'debit_minor': 0,
            'credit_minor': exp.total_minor,
            'description': f'Payable {exp.vendor_name}',
            'party_type': 'supplier' if exp.supplier_id else '',
            'party_id': exp.supplier_id,
            'party_name': exp.vendor_name,
        })

    return create_journal_entry(
        tenant=exp.tenant,
        entry_date=exp.expense_date,
        entry_kind=JournalEntry.EntryKind.AUTOMATED,
        memo=f'Expense {exp.voucher_number}: {exp.vendor_name}',
        lines=lines,
        source_event_type='expense_voucher',
        source_event_id=str(exp.id),
        source_document_number=exp.voucher_number,
        idempotency_key=f'exp:{exp.id}',
        actor_name=actor_name,
    )
