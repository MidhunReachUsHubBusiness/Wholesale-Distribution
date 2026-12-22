from datetime import date
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.customers.models import Customer
from apps.inventory.models import InventoryCostLayer, InventoryStock
from apps.inventory.services import to_minor
from apps.purchasing.models import PurchaseBill
from apps.returns.models import CreditNote, DebitNote
from apps.sales.models import PaymentRecord, SalesInvoice
from apps.suppliers.models import Supplier
from apps.tenancy.models import Tenant

from .models import (
    BankStatementLine,
    CashBankAccount,
    ExpenseVoucher,
    FiscalPeriod,
    JournalEntry,
    JournalLine,
    LedgerAccount,
)
from .posting import (
    ensure_coa_and_periods_bootstrapped,
    minor_to_str,
    resolve_period_for_date,
)

POSTED_STATUSES = (JournalEntry.Status.POSTED, JournalEntry.Status.REVERSED)


def _signed_balance_minor(normal_balance: str, debit_minor: int, credit_minor: int) -> int:
    if normal_balance == 'debit':
        return debit_minor - credit_minor
    return credit_minor - debit_minor


def build_account_balance_views(tenant: Tenant) -> list[dict]:
    ensure_coa_and_periods_bootstrapped(tenant)
    accounts = list(LedgerAccount.objects.filter(tenant=tenant).order_by('code'))
    agg = (
        JournalLine.objects.filter(
            journal__tenant=tenant,
            journal__status__in=POSTED_STATUSES,
        )
        .values('account_id')
        .annotate(
            dr=Sum('debit_minor'),
            cr=Sum('credit_minor'),
            cnt=Count('id'),
        )
    )
    by_acc = {row['account_id']: row for row in agg}

    out = []
    for acc in accounts:
        row = by_acc.get(acc.id, {})
        dr = int(row.get('dr') or 0)
        cr = int(row.get('cr') or 0)
        net = _signed_balance_minor(acc.normal_balance, dr, cr)
        out.append(
            {
                'id': str(acc.id),
                'tenant_id': str(acc.tenant_id),
                'code': acc.code,
                'name': acc.name,
                'description': acc.description,
                'account_type': acc.account_type,
                'sub_type': acc.sub_type,
                'normal_balance': acc.normal_balance,
                'parent_account_id': str(acc.parent_account_id) if acc.parent_account_id else None,
                'system_key': acc.system_key or None,
                'is_system_control': acc.is_system_control,
                'allow_direct_posting': acc.allow_direct_posting,
                'is_active': acc.is_active,
                'created_at': acc.created_at.isoformat(),
                'updated_at': acc.updated_at.isoformat(),
                'posted_debit_minor': dr,
                'posted_credit_minor': cr,
                'net_balance_minor': net,
                'posted_debit': minor_to_str(dr),
                'posted_credit': minor_to_str(cr),
                'net_balance': minor_to_str(net),
                'journal_line_count': int(row.get('cnt') or 0),
            }
        )
    return out


def build_general_ledger(
    tenant: Tenant,
    *,
    account_id: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict:
    ensure_coa_and_periods_bootstrapped(tenant)
    acc = None
    if account_id and account_id != 'all':
        acc = LedgerAccount.objects.filter(id=account_id, tenant=tenant).first()

    qs = (
        JournalLine.objects.filter(
            journal__tenant=tenant,
            journal__status__in=POSTED_STATUSES,
        )
        .select_related('journal__period', 'account')
        .order_by('journal__entry_date', 'journal__created_at', 'line_number')
    )
    if acc is not None:
        qs = qs.filter(account=acc)

    opening_minor = 0
    if date_from is not None:
        prior = qs.filter(journal__entry_date__lt=date_from).aggregate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
        p_dr = int(prior['dr'] or 0)
        p_cr = int(prior['cr'] or 0)
        if acc is not None:
            opening_minor = _signed_balance_minor(acc.normal_balance, p_dr, p_cr)
        else:
            opening_minor = p_dr - p_cr
        qs = qs.filter(journal__entry_date__gte=date_from)
    if date_to is not None:
        qs = qs.filter(journal__entry_date__lte=date_to)

    running = opening_minor
    rows = []
    for line in qs[:500]:
        nb = acc.normal_balance if acc else line.account.normal_balance
        delta = _signed_balance_minor(nb, int(line.debit_minor), int(line.credit_minor))
        running += delta
        rows.append(
            {
                'id': str(line.id),
                'journal_id': str(line.journal_id),
                'journal_number': line.journal.journal_number,
                'entry_date': line.journal.entry_date.isoformat(),
                'period_name': line.journal.period.name,
                'source_event_type': line.journal.source_event_type,
                'source_document_number': line.journal.source_document_number or None,
                'account_id': str(line.account_id),
                'account_code': line.account.code,
                'account_name': line.account.name,
                'party_name': line.party_name or None,
                'description': line.description or line.journal.memo,
                'debit_minor': int(line.debit_minor),
                'credit_minor': int(line.credit_minor),
                'debit_amount': minor_to_str(line.debit_minor),
                'credit_amount': minor_to_str(line.credit_minor),
                'running_balance_minor': running,
                'running_balance': minor_to_str(running),
            }
        )

    return {
        'account_id': str(acc.id) if acc else None,
        'account_code': acc.code if acc else None,
        'account_name': acc.name if acc else None,
        'normal_balance': acc.normal_balance if acc else None,
        'opening_balance_minor': opening_minor,
        'opening_balance': minor_to_str(opening_minor),
        'closing_balance_minor': running,
        'closing_balance': minor_to_str(running),
        'rows': rows,
    }


def build_trial_balance(tenant: Tenant, *, as_of_date: date, period_id: str | None = None) -> dict:
    ensure_coa_and_periods_bootstrapped(tenant)
    qs = JournalLine.objects.filter(
        journal__tenant=tenant,
        journal__status__in=POSTED_STATUSES,
    )
    if period_id and period_id != 'all':
        qs = qs.filter(journal__period_id=period_id)
    else:
        qs = qs.filter(journal__entry_date__lte=as_of_date)

    agg = qs.values('account_id').annotate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
    by_acc = {r['account_id']: r for r in agg}
    accounts = LedgerAccount.objects.filter(tenant=tenant).order_by('code')

    rows = []
    tot_dr = 0
    tot_cr = 0
    for acc in accounts:
        r = by_acc.get(acc.id, {})
        dr = int(r.get('dr') or 0)
        cr = int(r.get('cr') or 0)
        if dr == 0 and cr == 0:
            continue
        net = _signed_balance_minor(acc.normal_balance, dr, cr)
        tot_dr += dr
        tot_cr += cr
        rows.append(
            {
                'account_id': str(acc.id),
                'account_code': acc.code,
                'account_name': acc.name,
                'account_type': acc.account_type,
                'normal_balance': acc.normal_balance,
                'debit_minor': dr,
                'credit_minor': cr,
                'debit_amount': minor_to_str(dr),
                'credit_amount': minor_to_str(cr),
                'net_balance_minor': net,
                'net_balance': minor_to_str(net),
            }
        )

    return {
        'as_of_date': as_of_date.isoformat(),
        'period_id': period_id if (period_id and period_id != 'all') else None,
        'currency': tenant.currency or 'INR',
        'rows': rows,
        'total_debit_minor': tot_dr,
        'total_credit_minor': tot_cr,
        'total_debit': minor_to_str(tot_dr),
        'total_credit': minor_to_str(tot_cr),
        'is_balanced': tot_dr == tot_cr,
    }


def _agg_account_nets(tenant: Tenant, *, date_from: date | None = None, date_to: date | None = None) -> dict:
    qs = JournalLine.objects.filter(
        journal__tenant=tenant,
        journal__status__in=POSTED_STATUSES,
    )
    if date_from is not None:
        qs = qs.filter(journal__entry_date__gte=date_from)
    if date_to is not None:
        qs = qs.filter(journal__entry_date__lte=date_to)
    return {
        r['account_id']: (int(r['dr'] or 0), int(r['cr'] or 0))
        for r in qs.values('account_id').annotate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
    }


def build_financial_statements(tenant: Tenant, *, date_from: date, date_to: date) -> dict:
    ensure_coa_and_periods_bootstrapped(tenant)
    accounts = list(LedgerAccount.objects.filter(tenant=tenant).order_by('code'))

    period_agg = _agg_account_nets(tenant, date_from=date_from, date_to=date_to)
    cum_agg = _agg_account_nets(tenant, date_to=date_to)

    revenue_lines, cogs_lines, opex_lines = [], [], []
    tot_rev = tot_cogs = tot_opex = 0

    asset_lines, liab_lines, equity_lines = [], [], []
    tot_assets = tot_liab = tot_equity_only = cum_earnings_minor = 0

    # For Cash Flow
    open_agg = _agg_account_nets(tenant, date_to=date_from)  # WAIT: opening should be < date_from!
    # Recompute exact opening strictly before date_from:
    from datetime import timedelta
    day_before = date_from - timedelta(days=1)
    prior_agg = _agg_account_nets(tenant, date_to=day_before)

    open_cash = close_cash = 0
    wc_items, inv_items, fin_items = [], [], []

    for acc in accounts:
        p_dr, p_cr = period_agg.get(acc.id, (0, 0))
        c_dr, c_cr = cum_agg.get(acc.id, (0, 0))
        b_dr, b_cr = prior_agg.get(acc.id, (0, 0))

        # P&L (over [date_from, date_to])
        # Revenue accounts: credit - debit (sales returns allowance is normal_balance='debit', so credit - debit < 0 correctly!)
        if acc.account_type == 'revenue':
            rev_val = p_cr - p_dr
            cum_earnings_minor += (c_cr - c_dr)
            if rev_val != 0:
                tot_rev += rev_val
                revenue_lines.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'amount_minor': rev_val, 'amount': minor_to_str(rev_val),
                })
        elif acc.account_type == 'expense':
            exp_val = p_dr - p_cr
            cum_earnings_minor -= (c_dr - c_cr)
            if acc.sub_type in ('cogs', 'inventory_adjustment'):
                if exp_val != 0:
                    tot_cogs += exp_val
                    cogs_lines.append({
                        'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                        'sub_type': acc.sub_type, 'amount_minor': exp_val, 'amount': minor_to_str(exp_val),
                    })
            else:
                if exp_val != 0:
                    tot_opex += exp_val
                    opex_lines.append({
                        'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                        'sub_type': acc.sub_type, 'amount_minor': exp_val, 'amount': minor_to_str(exp_val),
                    })

        # Balance Sheet (cumulative <= date_to) & Indirect Cash Flow Delta
        elif acc.account_type == 'asset':
            c_bal = c_dr - c_cr
            b_bal = b_dr - b_cr
            if c_bal != 0:
                tot_assets += c_bal
                asset_lines.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'amount_minor': c_bal, 'amount': minor_to_str(c_bal),
                })
            if acc.sub_type == 'cash_and_bank':
                open_cash += b_bal
                close_cash += c_bal
            else:
                cash_eff = -(c_bal - b_bal)
                if cash_eff != 0:
                    item = {
                        'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                        'sub_type': acc.sub_type, 'cash_effect_minor': cash_eff, 'cash_effect': minor_to_str(cash_eff),
                    }
                    if acc.sub_type == 'fixed_asset':
                        inv_items.append(item)
                    else:
                        wc_items.append(item)

        elif acc.account_type == 'liability':
            c_bal = c_cr - c_dr
            b_bal = b_cr - b_dr
            if c_bal != 0:
                tot_liab += c_bal
                liab_lines.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'amount_minor': c_bal, 'amount': minor_to_str(c_bal),
                })
            cash_eff = c_bal - b_bal
            if cash_eff != 0:
                wc_items.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'cash_effect_minor': cash_eff, 'cash_effect': minor_to_str(cash_eff),
                })

        elif acc.account_type == 'equity':
            c_bal = c_cr - c_dr
            b_bal = b_cr - b_dr
            if c_bal != 0:
                tot_equity_only += c_bal
                equity_lines.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'amount_minor': c_bal, 'amount': minor_to_str(c_bal),
                })
            cash_eff = c_bal - b_bal
            if cash_eff != 0:
                fin_items.append({
                    'account_id': str(acc.id), 'account_code': acc.code, 'account_name': acc.name,
                    'sub_type': acc.sub_type, 'cash_effect_minor': cash_eff, 'cash_effect': minor_to_str(cash_eff),
                })

    gross_profit = tot_rev - tot_cogs
    net_profit = gross_profit - tot_opex
    tot_equity = tot_equity_only + cum_earnings_minor
    tot_liab_and_eq = tot_liab + tot_equity
    bs_variance = tot_assets - tot_liab_and_eq

    wc_tot = sum(i['cash_effect_minor'] for i in wc_items)
    op_cash = net_profit + wc_tot
    inv_cash = sum(i['cash_effect_minor'] for i in inv_items)
    fin_cash = sum(i['cash_effect_minor'] for i in fin_items)
    net_cash_chg = op_cash + inv_cash + fin_cash
    computed_close_cash = open_cash + net_cash_chg
    cf_variance = computed_close_cash - close_cash

    currency = tenant.currency or 'INR'
    return {
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'currency': currency,
        'profit_and_loss': {
            'revenue_lines': revenue_lines,
            'total_revenue_minor': tot_rev,
            'total_revenue': minor_to_str(tot_rev),
            'cogs_lines': cogs_lines,
            'total_cogs_minor': tot_cogs,
            'total_cogs': minor_to_str(tot_cogs),
            'gross_profit_minor': gross_profit,
            'gross_profit': minor_to_str(gross_profit),
            'operating_expense_lines': opex_lines,
            'total_operating_expense_minor': tot_opex,
            'total_operating_expense': minor_to_str(tot_opex),
            'net_profit_minor': net_profit,
            'net_profit': minor_to_str(net_profit),
        },
        'balance_sheet': {
            'as_of_date': date_to.isoformat(),
            'asset_lines': asset_lines,
            'total_assets_minor': tot_assets,
            'total_assets': minor_to_str(tot_assets),
            'liability_lines': liab_lines,
            'total_liabilities_minor': tot_liab,
            'total_liabilities': minor_to_str(tot_liab),
            'equity_lines': equity_lines,
            'current_earnings_minor': cum_earnings_minor,
            'current_earnings': minor_to_str(cum_earnings_minor),
            'total_equity_minor': tot_equity,
            'total_equity': minor_to_str(tot_equity),
            'total_liabilities_and_equity_minor': tot_liab_and_eq,
            'total_liabilities_and_equity': minor_to_str(tot_liab_and_eq),
            'variance_minor': bs_variance,
            'is_balanced': bs_variance == 0,
        },
        'cash_flow_statement': {
            'date_from': date_from.isoformat(),
            'date_to': date_to.isoformat(),
            'currency': currency,
            'net_profit_minor': net_profit,
            'net_profit': minor_to_str(net_profit),
            'working_capital_adjustments': wc_items,
            'operating_working_capital_total_minor': wc_tot,
            'operating_working_capital_total': minor_to_str(wc_tot),
            'net_cash_from_operating_minor': op_cash,
            'net_cash_from_operating': minor_to_str(op_cash),
            'investing_activities': inv_items,
            'net_cash_from_investing_minor': inv_cash,
            'net_cash_from_investing': minor_to_str(inv_cash),
            'financing_activities': fin_items,
            'net_cash_from_financing_minor': fin_cash,
            'net_cash_from_financing': minor_to_str(fin_cash),
            'opening_cash_minor': open_cash,
            'opening_cash': minor_to_str(open_cash),
            'net_cash_change_minor': net_cash_chg,
            'net_cash_change': minor_to_str(net_cash_chg),
            'closing_cash_minor': computed_close_cash,
            'closing_cash': minor_to_str(computed_close_cash),
            'gl_closing_cash_minor': close_cash,
            'gl_closing_cash': minor_to_str(close_cash),
            'variance_minor': cf_variance,
            'reconciles_to_cash_accounts': cf_variance == 0,
        },
    }


def build_subledger_summary(tenant: Tenant, *, sub_type: str, as_of_date: date) -> dict:
    coa = ensure_coa_and_periods_bootstrapped(tenant)
    control_acc = coa['accounts_receivable'] if sub_type == 'receivable' else coa['accounts_payable']
    agg = JournalLine.objects.filter(
        journal__tenant=tenant,
        journal__status__in=POSTED_STATUSES,
        journal__entry_date__lte=as_of_date,
        account=control_acc,
    ).aggregate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
    control_bal = _signed_balance_minor(
        control_acc.normal_balance,
        int(agg['dr'] or 0),
        int(agg['cr'] or 0),
    )

    parties_rows = []
    open_docs = []
    sub_total = 0

    if sub_type == 'receivable':
        customers = Customer.objects.filter(tenant=tenant).order_by('name')
        invs = list(SalesInvoice.objects.filter(tenant=tenant).exclude(status__in=(SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED)))
        cns = list(CreditNote.objects.filter(tenant=tenant, status__in=(CreditNote.Status.ISSUED, CreditNote.Status.APPLIED)))
        pmts = list(PaymentRecord.objects.filter(tenant=tenant, direction=PaymentRecord.Direction.INBOUND_CUSTOMER))

        for c in customers:
            open_bal = to_minor(c.opening_balance)
            c_invs = [i for i in invs if i.customer_id == c.id]
            c_pmts = [p for p in pmts if p.customer_id == c.id]
            c_cns = [n for n in cns if n.customer_id == c.id]
            billed = sum(to_minor(i.grand_total) for i in c_invs)
            paid = sum(to_minor(p.amount) for p in c_pmts)
            notes_m = sum(to_minor(n.grand_total) for n in c_cns)
            closing = open_bal + billed - paid - notes_m
            buckets = {'current': max(0, open_bal), 'd1': 0, 'd31': 0, 'd61': 0, 'd90': 0}

            for inv in c_invs:
                out_m = to_minor(inv.outstanding_amount)
                if out_m <= 0:
                    continue
                overdue = max(0, (as_of_date - inv.due_date).days)
                if overdue == 0:
                    buckets['current'] += out_m
                elif overdue <= 30:
                    buckets['d1'] += out_m
                elif overdue <= 60:
                    buckets['d31'] += out_m
                elif overdue <= 90:
                    buckets['d61'] += out_m
                else:
                    buckets['d90'] += out_m

                open_docs.append(
                    {
                        'document_id': str(inv.id), 'document_number': inv.invoice_number,
                        'document_date': inv.invoice_date.isoformat(), 'due_date': inv.due_date.isoformat(),
                        'days_overdue': overdue, 'party_id': str(c.id), 'party_name': c.name,
                        'grand_total': minor_to_str(to_minor(inv.grand_total)),
                        'paid_amount': minor_to_str(to_minor(inv.paid_amount)),
                        'notes_amount': minor_to_str(to_minor(inv.credited_amount)),
                        'outstanding_amount': minor_to_str(out_m), 'status': inv.status,
                    }
                )

            sub_total += closing
            parties_rows.append(
                {
                    'party_id': str(c.id), 'party_code': c.code, 'party_name': c.name,
                    'tax_registration_type': c.tax_registration_type, 'gstin': c.gstin or None,
                    'credit_limit_minor': to_minor(c.credit_limit), 'opening_balance_minor': open_bal,
                    'billed_minor': billed, 'paid_minor': paid, 'notes_minor': notes_m,
                    'closing_balance_minor': closing,
                    'opening_balance': minor_to_str(open_bal), 'billed_total': minor_to_str(billed),
                    'paid_total': minor_to_str(paid), 'notes_total': minor_to_str(notes_m),
                    'closing_balance': minor_to_str(closing),
                    'aging': {
                        'current': minor_to_str(buckets['current']),
                        'days1To30': minor_to_str(buckets['d1']),
                        'days31To60': minor_to_str(buckets['d31']),
                        'days61To90': minor_to_str(buckets['d61']),
                        'days90Plus': minor_to_str(buckets['d90']),
                    },
                }
            )
    else:
        suppliers = Supplier.objects.filter(tenant=tenant).order_by('name')
        bills = list(PurchaseBill.objects.filter(tenant=tenant).exclude(status__in=(PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED)))
        dns = list(DebitNote.objects.filter(tenant=tenant, status__in=(DebitNote.Status.ISSUED, DebitNote.Status.APPLIED)))
        pmts = list(PaymentRecord.objects.filter(tenant=tenant, direction=PaymentRecord.Direction.OUTBOUND_SUPPLIER))

        for s in suppliers:
            open_bal = to_minor(s.opening_balance)
            s_bills = [b for b in bills if b.supplier_id == s.id]
            s_pmts = [p for p in pmts if p.supplier_id == s.id]
            s_dns = [n for n in dns if n.supplier_id == s.id]
            billed = sum(to_minor(b.grand_total) for b in s_bills)
            paid = sum(to_minor(p.amount) for p in s_pmts)
            notes_m = sum(to_minor(n.grand_total) for n in s_dns)
            closing = open_bal + billed - paid - notes_m
            buckets = {'current': max(0, open_bal), 'd1': 0, 'd31': 0, 'd61': 0, 'd90': 0}

            for bill in s_bills:
                out_m = to_minor(bill.outstanding_amount)
                if out_m <= 0:
                    continue
                overdue = max(0, (as_of_date - bill.due_date).days)
                if overdue == 0:
                    buckets['current'] += out_m
                elif overdue <= 30:
                    buckets['d1'] += out_m
                elif overdue <= 60:
                    buckets['d31'] += out_m
                elif overdue <= 90:
                    buckets['d61'] += out_m
                else:
                    buckets['d90'] += out_m

                open_docs.append(
                    {
                        'document_id': str(bill.id), 'document_number': bill.bill_number,
                        'document_date': bill.supplier_invoice_date.isoformat(), 'due_date': bill.due_date.isoformat(),
                        'days_overdue': overdue, 'party_id': str(s.id), 'party_name': s.name,
                        'grand_total': minor_to_str(to_minor(bill.grand_total)),
                        'paid_amount': minor_to_str(to_minor(bill.paid_amount)),
                        'notes_amount': minor_to_str(to_minor(bill.debited_amount)),
                        'outstanding_amount': minor_to_str(out_m), 'status': bill.status,
                    }
                )

            sub_total += closing
            parties_rows.append(
                {
                    'party_id': str(s.id), 'party_code': s.code, 'party_name': s.name,
                    'tax_registration_type': s.tax_registration_type, 'gstin': s.gstin or None,
                    'credit_limit_minor': to_minor(s.credit_limit), 'opening_balance_minor': open_bal,
                    'billed_minor': billed, 'paid_minor': paid, 'notes_minor': notes_m,
                    'closing_balance_minor': closing,
                    'opening_balance': minor_to_str(open_bal), 'billed_total': minor_to_str(billed),
                    'paid_total': minor_to_str(paid), 'notes_total': minor_to_str(notes_m),
                    'closing_balance': minor_to_str(closing),
                    'aging': {
                        'current': minor_to_str(buckets['current']),
                        'days1To30': minor_to_str(buckets['d1']),
                        'days31To60': minor_to_str(buckets['d31']),
                        'days61To90': minor_to_str(buckets['d61']),
                        'days90Plus': minor_to_str(buckets['d90']),
                    },
                }
            )

    variance = control_bal - sub_total
    return {
        'type': sub_type,
        'as_of_date': as_of_date.isoformat(),
        'currency': tenant.currency or 'INR',
        'control_account_code': control_acc.code,
        'control_account_name': control_acc.name,
        'control_account_balance_minor': control_bal,
        'control_account_balance': minor_to_str(control_bal),
        'subledger_total_minor': sub_total,
        'subledger_total': minor_to_str(sub_total),
        'variance_minor': variance,
        'reconciled': variance == 0,
        'parties': parties_rows,
        'open_documents': open_docs,
    }


def build_gst_tax_report(tenant: Tenant, *, date_from: date, date_to: date) -> dict:
    coa = ensure_coa_and_periods_bootstrapped(tenant)
    gst_supported = tenant.tax_registration_type == Tenant.TaxRegime.REGULAR_GST
    regime_note = (
        f'Registered Indian GST ({tenant.gstin or "GSTIN pending"})'
        if gst_supported
        else f'Registration regime "{tenant.tax_registration_type}": Input GST ITC and output tax liability are disabled.'
    )

    out_c = out_s = out_i = out_cn = 0
    in_c = in_s = in_i = in_dn = blocked_itc = 0
    txs = []

    for inv in SalesInvoice.objects.filter(tenant=tenant, invoice_date__gte=date_from, invoice_date__lte=date_to).exclude(status__in=(SalesInvoice.Status.DRAFT, SalesInvoice.Status.CANCELLED)).select_related('customer'):
        c, s, i = to_minor(inv.cgst_total), to_minor(inv.sgst_total), to_minor(inv.igst_total)
        out_c += c
        out_s += s
        out_i += i
        txs.append({
            'id': str(inv.id), 'date': inv.invoice_date.isoformat(), 'document_type': 'Sales Invoice',
            'document_number': inv.invoice_number, 'party_name': inv.customer.name,
            'party_gstin': inv.customer.gstin or None, 'supply_type': inv.supply_type,
            'taxable_amount': minor_to_str(to_minor(inv.taxable_value)),
            'cgst_amount': minor_to_str(c), 'sgst_amount': minor_to_str(s), 'igst_amount': minor_to_str(i),
            'tax_effect': 'output_liability', 'journal_number': None,
        })

    for cn in CreditNote.objects.filter(tenant=tenant, issue_date__gte=date_from, issue_date__lte=date_to).select_related('customer'):
        c, s, i = to_minor(cn.cgst_total), to_minor(cn.sgst_total), to_minor(cn.igst_total)
        out_cn += c + s + i
        txs.append({
            'id': str(cn.id), 'date': cn.issue_date.isoformat(), 'document_type': 'Credit Note',
            'document_number': cn.credit_note_number, 'party_name': cn.customer.name,
            'party_gstin': cn.customer.gstin or None, 'supply_type': 'intra_state',
            'taxable_amount': minor_to_str(to_minor(cn.taxable_value)),
            'cgst_amount': minor_to_str(c), 'sgst_amount': minor_to_str(s), 'igst_amount': minor_to_str(i),
            'tax_effect': 'output_reduction', 'journal_number': None,
        })

    for bill in PurchaseBill.objects.filter(tenant=tenant, supplier_invoice_date__gte=date_from, supplier_invoice_date__lte=date_to).exclude(status__in=(PurchaseBill.Status.DRAFT, PurchaseBill.Status.CANCELLED)).select_related('supplier'):
        c, s, i = to_minor(bill.cgst_total), to_minor(bill.sgst_total), to_minor(bill.igst_total)
        in_c += c
        in_s += s
        in_i += i
        txs.append({
            'id': str(bill.id), 'date': bill.supplier_invoice_date.isoformat(), 'document_type': 'Purchase Bill',
            'document_number': bill.bill_number, 'party_name': bill.supplier.name,
            'party_gstin': bill.supplier.gstin or None, 'supply_type': bill.supply_type,
            'taxable_amount': minor_to_str(to_minor(bill.taxable_value)),
            'cgst_amount': minor_to_str(c), 'sgst_amount': minor_to_str(s), 'igst_amount': minor_to_str(i),
            'tax_effect': 'input_itc', 'journal_number': None,
        })

    for dn in DebitNote.objects.filter(tenant=tenant, issue_date__gte=date_from, issue_date__lte=date_to).select_related('supplier'):
        c, s, i = to_minor(dn.cgst_total), to_minor(dn.sgst_total), to_minor(dn.igst_total)
        in_dn += c + s + i
        txs.append({
            'id': str(dn.id), 'date': dn.issue_date.isoformat(), 'document_type': 'Debit Note',
            'document_number': dn.debit_note_number, 'party_name': dn.supplier.name,
            'party_gstin': dn.supplier.gstin or None, 'supply_type': 'intra_state',
            'taxable_amount': minor_to_str(to_minor(dn.taxable_value)),
            'cgst_amount': minor_to_str(c), 'sgst_amount': minor_to_str(s), 'igst_amount': minor_to_str(i),
            'tax_effect': 'input_reduction', 'journal_number': None,
        })

    for exp in ExpenseVoucher.objects.filter(tenant=tenant, expense_date__gte=date_from, expense_date__lte=date_to, status=ExpenseVoucher.Status.POSTED):
        c, s, i = exp.cgst_minor, exp.sgst_minor, exp.igst_minor
        if exp.tax_eligible_for_itc:
            in_c += c
            in_s += s
            in_i += i
            eff = 'input_itc'
        else:
            blocked_itc += c + s + i
            eff = 'blocked_itc'
        txs.append({
            'id': str(exp.id), 'date': exp.expense_date.isoformat(), 'document_type': 'Expense Voucher',
            'document_number': exp.voucher_number, 'party_name': exp.vendor_name,
            'party_gstin': exp.vendor_gstin or None, 'supply_type': exp.supply_type,
            'taxable_amount': minor_to_str(exp.taxable_minor),
            'cgst_amount': minor_to_str(c), 'sgst_amount': minor_to_str(s), 'igst_amount': minor_to_str(i),
            'tax_effect': eff, 'journal_number': exp.posted_journal.journal_number if exp.posted_journal else None,
        })

    out_gross = out_c + out_s + out_i
    net_out = out_gross - out_cn
    in_gross = in_c + in_s + in_i
    net_itc = in_gross - in_dn
    net_payable = net_out - net_itc

    gl_out_agg = JournalLine.objects.filter(
        journal__tenant=tenant, journal__status__in=POSTED_STATUSES,
        account__system_key__in=('output_cgst', 'output_sgst', 'output_igst'),
    ).aggregate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
    gl_out_bal = int(gl_out_agg['cr'] or 0) - int(gl_out_agg['dr'] or 0)

    gl_in_agg = JournalLine.objects.filter(
        journal__tenant=tenant, journal__status__in=POSTED_STATUSES,
        account__system_key__in=('input_cgst', 'input_sgst', 'input_igst'),
    ).aggregate(dr=Sum('debit_minor'), cr=Sum('credit_minor'))
    gl_in_bal = int(gl_in_agg['dr'] or 0) - int(gl_in_agg['cr'] or 0)

    return {
        'tenant_tax_type': tenant.tax_registration_type,
        'tenant_gstin': tenant.gstin or None,
        'gst_supported': gst_supported,
        'regime_note': regime_note,
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'currency': tenant.currency or 'INR',
        'output_cgst': minor_to_str(out_c),
        'output_sgst': minor_to_str(out_s),
        'output_igst': minor_to_str(out_i),
        'output_gross_total': minor_to_str(out_gross),
        'output_credit_note_adjustment': minor_to_str(out_cn),
        'net_output_tax': minor_to_str(net_out),
        'input_cgst': minor_to_str(in_c),
        'input_sgst': minor_to_str(in_s),
        'input_igst': minor_to_str(in_i),
        'input_gross_itc': minor_to_str(in_gross),
        'input_debit_note_adjustment': minor_to_str(in_dn),
        'net_eligible_itc': minor_to_str(net_itc),
        'blocked_itc_tax': minor_to_str(blocked_itc),
        'net_gst_payable': minor_to_str(net_payable),
        'gl_output_tax_balance': minor_to_str(gl_out_bal),
        'gl_input_itc_balance': minor_to_str(gl_in_bal),
        'transactions': sorted(txs, key=lambda r: r['date'], reverse=True),
    }


def build_finance_dashboard(tenant: Tenant) -> dict:
    ensure_coa_and_periods_bootstrapped(tenant)
    today = timezone.localdate()
    period = resolve_period_for_date(tenant, today)
    bal_views = build_account_balance_views(tenant)

    cash_bal = sum(b['net_balance_minor'] for b in bal_views if b['sub_type'] == 'cash_and_bank')
    ar_bal = sum(b['net_balance_minor'] for b in bal_views if b['sub_type'] == 'accounts_receivable')
    ap_bal = sum(b['net_balance_minor'] for b in bal_views if b['sub_type'] == 'accounts_payable')
    inv_bal = sum(b['net_balance_minor'] for b in bal_views if b['sub_type'] == 'inventory_asset')

    stmts = build_financial_statements(tenant, date_from=period.start_date, date_to=period.end_date)
    gst = build_gst_tax_report(tenant, date_from=period.start_date, date_to=period.end_date)
    tb = build_trial_balance(tenant, as_of_date=today)

    return {
        'currency': tenant.currency or 'INR',
        'current_period_name': period.name,
        'current_period_status': period.status,
        'cash_and_bank_balance': minor_to_str(cash_bal),
        'accounts_receivable': minor_to_str(ar_bal),
        'accounts_payable': minor_to_str(ap_bal),
        'inventory_valuation': minor_to_str(inv_bal),
        'period_revenue': stmts['profit_and_loss']['total_revenue'],
        'period_expenses_and_cogs': minor_to_str(
            stmts['profit_and_loss']['total_cogs_minor'] + stmts['profit_and_loss']['total_operating_expense_minor']
        ),
        'period_net_profit': stmts['profit_and_loss']['net_profit'],
        'net_gst_payable': gst['net_gst_payable'],
        'posted_journals_count': JournalEntry.objects.filter(tenant=tenant, status__in=POSTED_STATUSES).count(),
        'draft_journals_count': JournalEntry.objects.filter(tenant=tenant, status=JournalEntry.Status.DRAFT).count(),
        'unreconciled_bank_lines_count': BankStatementLine.objects.filter(tenant=tenant, status=BankStatementLine.Status.UNMATCHED).count(),
        'trial_balance_balanced': tb['is_balanced'],
    }
