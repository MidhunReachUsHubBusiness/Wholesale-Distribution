# Phase 4 Double-Entry Accounting Architecture

Implementation module: `server/apps/finance/` (`models.py`, `posting.py`, `reports.py`, `views.py`).

## 1. Core Accounting Invariants

1. **Precision**: All ledger postings store exact integer minor units (`BigIntegerField`: `debit_minor`, `credit_minor`) with DB `CheckConstraint` guarantees (`debit_minor >= 0`, `credit_minor >= 0`) and format API responses as explicit decimal strings (`"8000.00"`).
2. **Strict Double-Entry Balance**: `_validate_journal_lines` requires at least 2 lines, single-sided positive values per line, and `sum(debit_minor) == sum(credit_minor) > 0`.
3. **Immutability & Reversals**: Posted or reversed `JournalEntry` rows cannot be edited or deleted. Corrections create a counter-entry via `reverse_posted_journal` (`idempotency_key=f'rev:{orig.id}'`).
4. **Control Account Protection**: System control accounts (`1100` AR, `1200` Inventory Asset, `1310-1330` Input GST, `2100` AP, `2110` GRN Clearing, `2210-2230` Output GST, `3200` Retained Earnings, `4100` Sales Revenue, `4150` Sales Returns, `5100` COGS, `5900` Rounding) block manual postings (`allow_direct_posting=False`, returning `SYSTEM_CONTROL_ACCOUNT_PROTECTED`).
5. **Derived Balances & Statements**: General Ledger, Trial Balance, P&L, Balance Sheet (`Assets == Liabilities + Equity + Current Earnings`), and Indirect Cash Flow Statement compute dynamically from `JournalLine` rows whose `JournalEntry.status in ('posted', 'reversed')` — no independent summary balance counters exist on accounts.

## 2. Bootstrapped 29-Account Chart of Accounts

`ensure_coa_and_periods_bootstrapped(tenant)` automatically provisions 29 accounts across `1xxx` Assets, `2xxx` Liabilities, `3xxx` Equity, `4xxx` Revenue, and `5xxx` Expenses plus default `CashBankAccount` records and 12 monthly `FiscalPeriod` records matching `tenant.financial_year_start`.

## 3. Automated Event-to-Journal Mappings

| Operational Event | Debit Account(s) | Credit Account(s) | Idempotency Key |
|---|---|---|---|
| Product Opening Stock | `1200 Inventory Asset` | `3300 Opening Balance Equity` | `mov:{movement.id}` |
| Party Opening Balance | `1100 AR` (Cust) / `3300` (Sup) | `3300` (Cust) / `2100 AP` (Sup) | `party-open:{type}:{id}` |
| GRN Receipt Accepted | `1200 Inventory Asset` | `2110 GRN Clearing` | `grn:{grn.id}` |
| Purchase Bill Recorded | `2110 GRN Clearing` + Input GST | `2100 Accounts Payable` | `bill:{bill.id}` |
| Physical Dispatch | `5100 COGS` (or `5180 Warranty`) | `1200 Inventory Asset` (at WAC) | `dispatch:{dispatch.id}` |
| Sales Invoice Issued | `1100 Accounts Receivable` | `4100 Revenue`, `4200`, Output GST | `inv:{inv.id}` |
| Invoice / Bill Cancel | Reverse of original posted JE | Reverse of original posted JE | `rev:{orig_je.id}` |
| Payments (Inbound/Outbound) | Bank/Cash (Inbound) / `2100 AP` (Out) | `1100 AR` (Inbound) / Bank/Cash | `pay:{payment.id}` |
| Sales Return Stock | `1200 Inventory` or `5160 Damaged` | `5100 COGS` | `sr-inv:{sr.id}:{mode}` |
| Credit Note Issued | `4150 Sales Returns` + Output GST | `1100 Accounts Receivable` | `cn:{cn.id}` |
| Debit Note Issued | `2100 Accounts Payable` | `1200 Inventory Asset` + Input GST | `dn:{dn.id}` |
| Expense Voucher Posted | `52xx` Expense + Eligible Input ITC | Bank/Cash or `2100 AP` | `exp:{exp.id}` |
| Stock Adjustment | `1200` (positive) / `5150`/`5160` (neg) | `5150`/`5160` (pos) / `1200` (neg) | `mov:{movement.id}` |

## 4. Period Locks, Subledger & Bank Reconciliation

- **Periods**: `open` -> `soft_closed` (requires `allowSoftClosedOverride` + `finance.override_period_lock`) -> `closed` (locked against all postings and reversals).
- **Subledgers**: `build_subledger_summary` cross-checks Customer/Supplier party subledgers against GL control accounts `1100` & `2100` (`reconciled: true/false`, `varianceMinor`).
- **Bank Reconciliation**: Database constraint `uq_fin_stmt_single_match_per_journal` ensures each posted `JournalEntry` can be matched to at most one `BankStatementLine` (`JOURNAL_ALREADY_MATCHED` 409).
