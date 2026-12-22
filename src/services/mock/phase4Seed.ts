import type {
  BankStatementLine,
  CashBankAccount,
  ExpenseVoucher,
  FiscalPeriod,
  FiscalPeriodStatus,
  JournalEntry,
  LedgerAccount,
  AccountSubType,
  AccountType,
  SystemAccountKey,
} from '@/features/finance/types/accounting';
import type { Tenant } from '@/types/tenant';
import { addMinor, minorToDecimalString, toMinorUnits, type MoneyMinor } from '@/utils/money';
import {
  createJournalEntryRecord,
  inventoryCostKey,
  postDispatchCogsJournal,
  postExpenseVoucherJournal,
  postGrnReceiptJournal,
  postPaymentJournal,
  postPurchaseBillJournal,
  postSalesInvoiceJournal,
  resolveAccountById,
  resolveSystemAccount,
  syncPartySubledgerBalances,
  type AccountingDbView,
} from './phase4PostingEngine';
import { nextDocumentNumber } from './referenceNumbers';

export interface Phase4DatabaseSlice {
  ledgerAccounts: LedgerAccount[];
  fiscalPeriods: FiscalPeriod[];
  journalEntries: JournalEntry[];
  cashBankAccounts: CashBankAccount[];
  bankStatementLines: BankStatementLine[];
  expenseVouchers: ExpenseVoucher[];
  wacByInventoryKey: Record<string, MoneyMinor>;
  processedIdempotencyKeys: Record<string, unknown>;
}

interface CoaTemplate {
  code: string;
  name: string;
  description: string;
  accountType: AccountType;
  subType: AccountSubType;
  normalBalance: 'debit' | 'credit';
  systemKey?: SystemAccountKey;
  isSystemControl: boolean;
  allowDirectPosting: boolean;
}

const DEFAULT_COA_TEMPLATES: CoaTemplate[] = [
  // Assets
  { code: '1010', name: 'Cash-in-Hand', description: 'Petty cash & showroom drawer cash.', accountType: 'asset', subType: 'cash_and_bank', normalBalance: 'debit', systemKey: 'cash_in_hand', isSystemControl: false, allowDirectPosting: true },
  { code: '1020', name: 'Primary Operating Bank', description: 'Primary current bank account for NEFT/RTGS/UPI.', accountType: 'asset', subType: 'cash_and_bank', normalBalance: 'debit', systemKey: 'primary_bank', isSystemControl: false, allowDirectPosting: true },
  { code: '1200', name: 'Accounts Receivable Control', description: 'Trade receivables from wholesale customers.', accountType: 'asset', subType: 'accounts_receivable', normalBalance: 'debit', systemKey: 'accounts_receivable', isSystemControl: true, allowDirectPosting: false },
  { code: '1300', name: 'Inventory Asset Control', description: 'Perpetual warehouse inventory valued at weighted average cost.', accountType: 'asset', subType: 'inventory_asset', normalBalance: 'debit', systemKey: 'inventory_asset', isSystemControl: true, allowDirectPosting: false },
  { code: '1410', name: 'Input CGST Recoverable', description: 'Intra-state Central GST Input Tax Credit.', accountType: 'asset', subType: 'input_tax_credit', normalBalance: 'debit', systemKey: 'input_cgst', isSystemControl: true, allowDirectPosting: false },
  { code: '1420', name: 'Input SGST Recoverable', description: 'Intra-state State GST Input Tax Credit.', accountType: 'asset', subType: 'input_tax_credit', normalBalance: 'debit', systemKey: 'input_sgst', isSystemControl: true, allowDirectPosting: false },
  { code: '1430', name: 'Input IGST Recoverable', description: 'Inter-state Integrated GST Input Tax Credit.', accountType: 'asset', subType: 'input_tax_credit', normalBalance: 'debit', systemKey: 'input_igst', isSystemControl: true, allowDirectPosting: false },
  { code: '1500', name: 'Prepaid Deposits & Rent', description: 'Warehouse security deposits and prepaid contracts.', accountType: 'asset', subType: 'other_current_asset', normalBalance: 'debit', isSystemControl: false, allowDirectPosting: true },
  { code: '1600', name: 'Warehouse Equipment & Racks', description: 'Material handling gear, racks, and forklifts.', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', isSystemControl: false, allowDirectPosting: true },

  // Liabilities
  { code: '2100', name: 'Accounts Payable Control', description: 'Trade payables owed to suppliers and vendors.', accountType: 'liability', subType: 'accounts_payable', normalBalance: 'credit', systemKey: 'accounts_payable', isSystemControl: true, allowDirectPosting: false },
  { code: '2110', name: 'GRN Clearing (Unbilled Purchases)', description: 'Accrual for accepted GRNs awaiting supplier purchase bill.', accountType: 'liability', subType: 'grn_clearing', normalBalance: 'credit', systemKey: 'grn_clearing', isSystemControl: true, allowDirectPosting: false },
  { code: '2210', name: 'Output CGST Payable', description: 'Intra-state Central GST collected on invoices.', accountType: 'liability', subType: 'output_tax_payable', normalBalance: 'credit', systemKey: 'output_cgst', isSystemControl: true, allowDirectPosting: false },
  { code: '2220', name: 'Output SGST Payable', description: 'Intra-state State GST collected on invoices.', accountType: 'liability', subType: 'output_tax_payable', normalBalance: 'credit', systemKey: 'output_sgst', isSystemControl: true, allowDirectPosting: false },
  { code: '2230', name: 'Output IGST Payable', description: 'Inter-state Integrated GST collected on invoices.', accountType: 'liability', subType: 'output_tax_payable', normalBalance: 'credit', systemKey: 'output_igst', isSystemControl: true, allowDirectPosting: false },
  { code: '2300', name: 'Accrued Salaries & Wages', description: 'Payroll and warehouse staffing accruals.', accountType: 'liability', subType: 'other_current_liability', normalBalance: 'credit', isSystemControl: false, allowDirectPosting: true },

  // Equity
  { code: '3100', name: "Owner's Paid-In Capital", description: 'Invested equity capital.', accountType: 'equity', subType: 'owner_equity', normalBalance: 'credit', isSystemControl: false, allowDirectPosting: true },
  { code: '3200', name: 'Retained Earnings', description: 'Accumulated prior-year net profits.', accountType: 'equity', subType: 'retained_earnings', normalBalance: 'credit', systemKey: 'retained_earnings', isSystemControl: false, allowDirectPosting: true },
  { code: '3900', name: 'Opening Balance Equity', description: 'Balancing offset for opening subledger & stock setup.', accountType: 'equity', subType: 'opening_balance_equity', normalBalance: 'credit', systemKey: 'opening_balance_equity', isSystemControl: true, allowDirectPosting: false },

  // Revenue
  { code: '4000', name: 'Wholesale Sales Revenue', description: 'Taxable goods sold on issued tax invoices.', accountType: 'revenue', subType: 'sales_revenue', normalBalance: 'credit', systemKey: 'sales_revenue', isSystemControl: true, allowDirectPosting: false },
  { code: '4100', name: 'Sales Returns & Allowances', description: 'Contra-revenue contra account for customer credit notes.', accountType: 'revenue', subType: 'sales_returns_contra', normalBalance: 'debit', systemKey: 'sales_returns_allowance', isSystemControl: true, allowDirectPosting: false },
  { code: '4200', name: 'Freight & Handling Income', description: 'Additional logistics & packing charges billed to buyers.', accountType: 'revenue', subType: 'other_income', normalBalance: 'credit', systemKey: 'other_shipping_charges_income', isSystemControl: false, allowDirectPosting: true },

  // Expenses & COGS
  { code: '5000', name: 'Cost of Goods Sold (COGS)', description: 'Weighted-average inventory cost recognized on dispatch.', accountType: 'expense', subType: 'cogs', normalBalance: 'debit', systemKey: 'cogs', isSystemControl: true, allowDirectPosting: false },
  { code: '5100', name: 'Inventory Shrinkage & Adjustments', description: 'Physical stock count variances and write-offs.', accountType: 'expense', subType: 'inventory_adjustment', normalBalance: 'debit', systemKey: 'inventory_shrinkage_adjustment', isSystemControl: false, allowDirectPosting: true },
  { code: '5200', name: 'Damaged Inventory Loss', description: 'Return QC losses on damaged customer returns.', accountType: 'expense', subType: 'inventory_adjustment', normalBalance: 'debit', systemKey: 'damaged_inventory_loss', isSystemControl: false, allowDirectPosting: true },
  { code: '5300', name: 'Warranty & Replacement Expense', description: 'Cost of zero-bill customer replacement orders.', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', systemKey: 'warranty_replacement_expense', isSystemControl: false, allowDirectPosting: true },
  { code: '5400', name: 'Purchase Price Variance', description: 'Differences between GRN estimate cost and supplier bill.', accountType: 'expense', subType: 'cogs', normalBalance: 'debit', systemKey: 'purchase_price_variance', isSystemControl: false, allowDirectPosting: true },
  { code: '5500', name: 'Inbound Logistics & Freight', description: 'Supplier freight & carrier bills.', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', isSystemControl: false, allowDirectPosting: true },
  { code: '5600', name: 'Warehouse Utilities & Cold Chain', description: 'Electricity, cold storage power, and warehouse rent.', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', isSystemControl: false, allowDirectPosting: true },
  { code: '5700', name: 'Office, Packaging & Admin Expense', description: 'Consumables, shrink wrap, printing, and software.', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', isSystemControl: false, allowDirectPosting: true },
  { code: '5900', name: 'Rounding Adjustment', description: 'Sub-rupee invoice/bill round-off variance.', accountType: 'expense', subType: 'rounding_adjustment', normalBalance: 'debit', systemKey: 'rounding_adjustment', isSystemControl: true, allowDirectPosting: false },
];

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startMonthIndexFromPreference(pref: string): number {
  const lower = pref.toLowerCase();
  if (lower.startsWith('jan')) return 0;
  if (lower.startsWith('jul')) return 6;
  if (lower.startsWith('oct')) return 9;
  return 3; // April default
}

export function buildFiscalPeriodsForTenant(
  tenant: Tenant,
  lockBeforeNov2026 = false,
): FiscalPeriod[] {
  const startMonthIdx = startMonthIndexFromPreference(tenant.preferences.financialYearStart || 'April');
  const startYear = 2026;
  const fiscalLabel =
    startMonthIdx === 0 ? `FY ${startYear}` : `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

  const periods: FiscalPeriod[] = [];
  for (let offset = 0; offset < 12; offset += 1) {
    const absMonth = startMonthIdx + offset;
    const year = startYear + Math.floor(absMonth / 12);
    const monthIdx = absMonth % 12;
    const mm = String(monthIdx + 1).padStart(2, '0');
    const lastDay = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const startDate = `${year}-${mm}-01`;
    const endDate = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
    const code = `${year}-${mm}`;

    let status: FiscalPeriodStatus = 'open';
    let closedByName: string | undefined;
    let closedAt: string | undefined;

    if (lockBeforeNov2026) {
      if (code < '2026-11') {
        status = 'closed';
        closedByName = 'Sneha Iyer';
        closedAt = `${endDate}T22:00:00.000Z`;
      } else if (code === '2026-11') {
        status = 'soft_closed';
        closedByName = 'Sneha Iyer';
        closedAt = '2026-12-03T11:30:00.000Z';
      }
    }

    periods.push({
      id: `fp-${tenant.id}-${code}`,
      tenantId: tenant.id,
      fiscalYearLabel: fiscalLabel,
      code,
      name: `${MONTH_NAMES[monthIdx]} ${year}`,
      startDate,
      endDate,
      status,
      closedByName,
      closedAt,
    });
  }
  return periods;
}

export function initializeAccountingForTenant(
  db: AccountingDbView,
  tenant: Tenant,
  options?: { lockHistorical?: boolean; nowIso?: string },
): { accounts: LedgerAccount[]; periods: FiscalPeriod[]; cashBankAccounts: CashBankAccount[] } {
  const nowIso = options?.nowIso ?? new Date().toISOString();

  const existingAcc = db.ledgerAccounts.filter((a) => a.tenantId === tenant.id);
  const accounts: LedgerAccount[] =
    existingAcc.length > 0
      ? existingAcc
      : DEFAULT_COA_TEMPLATES.map((tpl) => {
          const acc: LedgerAccount = {
            id: `coa-${tenant.id}-${tpl.code}`,
            tenantId: tenant.id,
            code: tpl.code,
            name: tpl.name,
            description: tpl.description,
            accountType: tpl.accountType,
            subType: tpl.subType,
            normalBalance: tpl.normalBalance,
            systemKey: tpl.systemKey,
            isSystemControl: tpl.isSystemControl,
            allowDirectPosting: tpl.allowDirectPosting,
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          db.ledgerAccounts.push(acc);
          return acc;
        });

  const periods =
    db.fiscalPeriods.some((p) => p.tenantId === tenant.id)
      ? db.fiscalPeriods.filter((p) => p.tenantId === tenant.id)
      : (() => {
          const created = buildFiscalPeriodsForTenant(tenant, Boolean(options?.lockHistorical));
          db.fiscalPeriods.push(...created);
          return created;
        })();

  const cashAcc = resolveSystemAccount(db, tenant.id, 'cash_in_hand');
  const bankAcc = resolveSystemAccount(db, tenant.id, 'primary_bank');

  const existingBank = db.cashBankAccounts.filter((b) => b.tenantId === tenant.id);
  const cashBankAccounts: CashBankAccount[] =
    existingBank.length > 0
      ? existingBank
      : (() => {
          const created: CashBankAccount[] = [
            {
              id: `cb-${tenant.id}-bank`,
              tenantId: tenant.id,
              accountName: `${tenant.name.split(' ')[0]} Primary Current A/c`,
              accountKind: 'bank',
              bankName: tenant.id === 'tenant-1' ? 'HDFC Bank' : 'ICICI Bank',
              accountNumberMasked: tenant.id === 'tenant-1' ? 'XXXX-8210' : 'XXXX-4190',
              ifscCode: tenant.id === 'tenant-1' ? 'HDFC0000240' : 'ICIC0000102',
              glAccountId: bankAcc.id,
              glAccountCode: bankAcc.code,
              glAccountName: bankAcc.name,
              isDefault: true,
              status: 'active',
              bookBalanceMinor: 0,
              bookBalance: '0.00',
              unreconciledStatementCount: 0,
              createdAt: nowIso,
            },
            {
              id: `cb-${tenant.id}-cash`,
              tenantId: tenant.id,
              accountName: 'Head Office Petty Cash Drawer',
              accountKind: 'cash',
              glAccountId: cashAcc.id,
              glAccountCode: cashAcc.code,
              glAccountName: cashAcc.name,
              isDefault: true,
              status: 'active',
              bookBalanceMinor: 0,
              bookBalance: '0.00',
              unreconciledStatementCount: 0,
              createdAt: nowIso,
            },
          ];
          db.cashBankAccounts.push(...created);
          return created;
        })();

  return { accounts, periods, cashBankAccounts };
}

export function createEmptyPhase4Slice(): Phase4DatabaseSlice {
  return {
    ledgerAccounts: [],
    fiscalPeriods: [],
    journalEntries: [],
    cashBankAccounts: [],
    bankStatementLines: [],
    expenseVouchers: [],
    wacByInventoryKey: {},
    processedIdempotencyKeys: {},
  };
}

/**
 * Seeds COA, Fiscal Periods, Cash/Bank accounts, balanced Opening Balances, and
 * idempotent historical journals for existing Phase 2 & 3 seed transactions so every
 * balance sheet, trial balance, subledger control, and inventory total ties cleanly.
 */
export function seedInitialAccountingState(db: AccountingDbView): void {
  // Seed WAC layers from Phase 2 products/variants
  for (const product of db.products) {
    db.wacByInventoryKey[inventoryCostKey(product.tenantId, product.id, null)] = toMinorUnits(
      product.purchasePrice,
    );
    for (const variant of product.variants) {
      db.wacByInventoryKey[inventoryCostKey(product.tenantId, product.id, variant.id)] =
        toMinorUnits(variant.purchasePrice);
    }
  }

  for (const tenant of db.tenants) {
    const isT1 = tenant.id === 'tenant-1';
    initializeAccountingForTenant(db, tenant, {
      lockHistorical: isT1,
      nowIso: '2026-11-01T09:00:00.000Z',
    });

    db.docSequences[`${tenant.id}:JE:2026`] = 0;
    db.docSequences[`${tenant.id}:EXP:2026`] = 0;

    // 1. Reconcile current sellable inventory minus seeded Dec GRNs + seeded Dec Dispatches
    let currentSellableInvMinor = 0;
    for (const stk of db.inventoryStocks) {
      if (stk.tenantId !== tenant.id) continue;
      const product = db.products.find((p) => p.id === stk.productId && p.tenantId === tenant.id);
      if (!product) continue;
      const variant = stk.variantId ? product.variants.find((v) => v.id === stk.variantId) : undefined;
      const wacMinor = toMinorUnits(variant?.purchasePrice ?? product.purchasePrice);
      const sellableQty = stk.availableQuantity + stk.reservedQuantity;
      currentSellableInvMinor = addMinor(currentSellableInvMinor, sellableQty * wacMinor);
    }

    const seededGrnsMinor = db.grns
      .filter((g) => g.tenantId === tenant.id)
      .reduce(
        (acc, g) =>
          addMinor(
            acc,
            g.items.reduce(
              (s, i) => addMinor(s, Math.round(i.acceptedQuantity * toMinorUnits(i.unitCost))),
              0,
            ),
          ),
        0,
      );

    const seededDispatchMinor = db.dispatches
      .filter((d) => d.tenantId === tenant.id && d.stockDeducted)
      .reduce(
        (acc, d) =>
          addMinor(
            acc,
            d.items.reduce((s, i) => {
              const p = db.products.find((pr) => pr.id === i.productId && pr.tenantId === tenant.id);
              const v = i.variantId ? p?.variants.find((vr) => vr.id === i.variantId) : undefined;
              return addMinor(s, i.dispatchQuantity * toMinorUnits(v?.purchasePrice ?? p?.purchasePrice ?? 0));
            }, 0),
          ),
        0,
      );

    // Note: Keep inventory Asset equal to physical sellable inventory * WAC when opening stock precedes Dec events
    const openingInventoryMinor = Math.max(
      0,
      currentSellableInvMinor - seededGrnsMinor + seededDispatchMinor,
    );

    // Sum opening AR / AP from Phase 2 partner opening balances
    const openingArMinor = db.customers
      .filter((c) => c.tenantId === tenant.id)
      .reduce((acc, c) => addMinor(acc, toMinorUnits(c.financial.openingBalance)), 0);

    const openingApMinor = db.suppliers
      .filter((s) => s.tenantId === tenant.id)
      .reduce((acc, s) => addMinor(acc, toMinorUnits(s.financial.openingBalance)), 0);

    const openingCashMinor = isT1 ? toMinorUnits(48000) : toMinorUnits(25000);
    const openingBankMinor = isT1 ? toMinorUnits(1450000) : toMinorUnits(680000);
    const totalOpeningAssets = addMinor(
      openingCashMinor,
      openingBankMinor,
      openingArMinor,
      openingInventoryMinor,
    );
    const netOpeningEquity = totalOpeningAssets - openingApMinor;
    const paidInCapital = isT1 ? toMinorUnits(1500000) : toMinorUnits(800000);
    const retainedOrOpeningEq = netOpeningEquity - paidInCapital;

    const cashAcc = resolveSystemAccount(db, tenant.id, 'cash_in_hand');
    const bankAcc = resolveSystemAccount(db, tenant.id, 'primary_bank');
    const arAcc = resolveSystemAccount(db, tenant.id, 'accounts_receivable');
    const invAcc = resolveSystemAccount(db, tenant.id, 'inventory_asset');
    const apAcc = resolveSystemAccount(db, tenant.id, 'accounts_payable');
    const capitalAcc = db.ledgerAccounts.find((a) => a.tenantId === tenant.id && a.code === '3100')!;
    const openEqAcc = resolveSystemAccount(db, tenant.id, 'opening_balance_equity');

    const openLines = [
      { accountId: cashAcc.id, debitMinor: openingCashMinor, creditMinor: 0, description: 'Opening petty cash' },
      { accountId: bankAcc.id, debitMinor: openingBankMinor, creditMinor: 0, description: 'Opening current bank balance' },
      ...(openingArMinor > 0
        ? [{ accountId: arAcc.id, debitMinor: openingArMinor, creditMinor: 0, description: 'Opening customer receivables' }]
        : []),
      ...(openingInventoryMinor > 0
        ? [{ accountId: invAcc.id, debitMinor: openingInventoryMinor, creditMinor: 0, description: 'Opening warehouse inventory stock' }]
        : []),
      ...(openingApMinor > 0
        ? [{ accountId: apAcc.id, debitMinor: 0, creditMinor: openingApMinor, description: 'Opening supplier payables' }]
        : []),
      { accountId: capitalAcc.id, debitMinor: 0, creditMinor: paidInCapital, description: "Initial owner's capital" },
      ...(retainedOrOpeningEq > 0
        ? [{ accountId: openEqAcc.id, debitMinor: 0, creditMinor: retainedOrOpeningEq, description: 'Opening balance equity' }]
        : retainedOrOpeningEq < 0
          ? [{ accountId: openEqAcc.id, debitMinor: Math.abs(retainedOrOpeningEq), creditMinor: 0, description: 'Opening balance deficit offset' }]
          : []),
    ];

    createJournalEntryRecord(db, tenant.id, {
      entryDate: '2026-11-01',
      entryKind: 'opening',
      sourceEventType: 'opening_balance',
      sourceDocumentNumber: 'OPENING-FY26',
      idempotencyKey: `opening:${tenant.id}`,
      reference: 'FY 2026-27',
      memo: `Opening balance ledger initialization for ${tenant.name}`,
      actorName: 'System Migration',
      postImmediately: true,
      isSystemPosting: true,
      allowSoftClosedOverride: true,
      createdAtOverride: '2026-11-01T09:05:00.000Z',
      lines: openLines,
    });

    // 2. Post seeded Dec transactions in chronological order
    for (const inv of db.salesInvoices.filter((i) => i.tenantId === tenant.id)) {
      postSalesInvoiceJournal(db, tenant.id, inv, inv.createdByName, inv.createdAt);
    }
    for (const dsp of db.dispatches.filter((d) => d.tenantId === tenant.id && d.stockDeducted)) {
      postDispatchCogsJournal(db, tenant.id, dsp, dsp.deliveryEmployeeName ?? 'Warehouse Staff', false, dsp.stockDeductedAt);
    }
    for (const grn of db.grns.filter((g) => g.tenantId === tenant.id)) {
      postGrnReceiptJournal(db, tenant.id, grn, grn.receivedByName, grn.createdAt);
    }
    for (const bill of db.purchaseBills.filter((b) => b.tenantId === tenant.id)) {
      postPurchaseBillJournal(db, tenant.id, bill, bill.createdByName, bill.createdAt);
    }
    for (const pay of db.payments.filter((p) => p.tenantId === tenant.id)) {
      postPaymentJournal(db, tenant.id, pay, pay.recordedByName, pay.createdAt);
    }

    // 3. Seed realistic expense vouchers & bank statement lines for Tenant 1
    if (isT1) {
      const utilitiesAcc = db.ledgerAccounts.find((a) => a.tenantId === tenant.id && a.code === '5600')!;
      const adminAcc = db.ledgerAccounts.find((a) => a.tenantId === tenant.id && a.code === '5700')!;
      const bankObj = db.cashBankAccounts.find((b) => b.id === `cb-${tenant.id}-bank`)!;

      const exp1Number = nextDocumentNumber(db.docSequences, tenant.id, 'EXP');
      const exp1: ExpenseVoucher = {
        id: 'exp-t1-1',
        tenantId: tenant.id,
        voucherNumber: exp1Number,
        expenseDate: '2026-12-19',
        categoryAccountId: utilitiesAcc.id,
        categoryAccountCode: utilitiesAcc.code,
        categoryAccountName: utilitiesAcc.name,
        vendorName: 'Adani Electricity Mumbai Ltd',
        vendorGstin: '27AAACA8821M1Z2',
        description: 'December MIDC hub power & cold-chain compressor tariff',
        supplyType: 'intra_state',
        gstRate: 18,
        taxEligibleForItc: true,
        taxableMinor: toMinorUnits(18000),
        cgstMinor: toMinorUnits(1620),
        sgstMinor: toMinorUnits(1620),
        igstMinor: 0,
        totalMinor: toMinorUnits(21240),
        taxableAmount: minorToDecimalString(toMinorUnits(18000)),
        cgstAmount: minorToDecimalString(toMinorUnits(1620)),
        sgstAmount: minorToDecimalString(toMinorUnits(1620)),
        igstAmount: '0.00',
        totalAmount: minorToDecimalString(toMinorUnits(21240)),
        settlementMode: 'paid_immediately',
        paymentAccountId: bankObj.id,
        paymentAccountName: bankObj.accountName,
        status: 'approved',
        createdByName: 'Sneha Iyer',
        approvedByName: 'Aarav Mehta',
        createdAt: '2026-12-19T12:00:00.000Z',
        updatedAt: '2026-12-19T12:00:00.000Z',
      };
      db.expenseVouchers.push(exp1);
      postExpenseVoucherJournal(db, tenant.id, exp1, 'Sneha Iyer');

      const exp2Number = nextDocumentNumber(db.docSequences, tenant.id, 'EXP');
      const exp2: ExpenseVoucher = {
        id: 'exp-t1-2',
        tenantId: tenant.id,
        voucherNumber: exp2Number,
        expenseDate: '2026-12-21',
        categoryAccountId: adminAcc.id,
        categoryAccountCode: adminAcc.code,
        categoryAccountName: adminAcc.name,
        vendorName: 'SafePack Industrial Consumables',
        vendorGstin: '27AABCS1129K1Z4',
        description: 'Pallet shrink-wrap rolls and barcode thermal labels',
        supplyType: 'intra_state',
        gstRate: 12,
        taxEligibleForItc: true,
        taxableMinor: toMinorUnits(4500),
        cgstMinor: toMinorUnits(270),
        sgstMinor: toMinorUnits(270),
        igstMinor: 0,
        totalMinor: toMinorUnits(5040),
        taxableAmount: minorToDecimalString(toMinorUnits(4500)),
        cgstAmount: minorToDecimalString(toMinorUnits(270)),
        sgstAmount: minorToDecimalString(toMinorUnits(270)),
        igstAmount: '0.00',
        totalAmount: minorToDecimalString(toMinorUnits(5040)),
        settlementMode: 'paid_immediately',
        paymentAccountId: bankObj.id,
        paymentAccountName: bankObj.accountName,
        status: 'draft',
        createdByName: 'Sneha Iyer',
        createdAt: '2026-12-21T16:00:00.000Z',
        updatedAt: '2026-12-21T16:00:00.000Z',
      };
      db.expenseVouchers.push(exp2);

      // Bank statement lines (1 pre-matched with NEFT-MM-88120, 1 unmatched for live demo)
      const invPayment = db.payments.find((p) => p.id === 'pay-1');
      const payJournal = db.journalEntries.find((j) => j.idempotencyKey === 'payment:pay-1');
      const supPay = db.payments.find((p) => p.id === 'pay-2');

      db.bankStatementLines.push(
        {
          id: 'bsl-1',
          tenantId: tenant.id,
          bankAccountId: bankObj.id,
          statementDate: '2026-12-18',
          description: 'NEFT CR / METRO MART RETAIL CHAIN',
          reference: invPayment?.paymentReference ?? 'NEFT-MM-88120',
          direction: 'deposit',
          amountMinor: toMinorUnits(invPayment?.amount ?? 0),
          amount: minorToDecimalString(toMinorUnits(invPayment?.amount ?? 0)),
          status: payJournal ? 'matched' : 'unmatched',
          matchedJournalId: payJournal?.id,
          matchedJournalNumber: payJournal?.journalNumber,
          matchedAt: '2026-12-19T10:00:00.000Z',
          createdAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: 'bsl-2',
          tenantId: tenant.id,
          bankAccountId: bankObj.id,
          statementDate: '2026-12-17',
          description: 'RTGS DR / SURYA AGRO STAPLES',
          reference: supPay?.paymentReference ?? 'RTGS-SUR-44201',
          direction: 'withdrawal',
          amountMinor: toMinorUnits(supPay?.amount ?? 50000),
          amount: minorToDecimalString(toMinorUnits(supPay?.amount ?? 50000)),
          status: 'unmatched',
          createdAt: '2026-12-18T09:00:00.000Z',
        },
        {
          id: 'bsl-3',
          tenantId: tenant.id,
          bankAccountId: bankObj.id,
          statementDate: '2026-12-19',
          description: 'BBPS BILL PAY / ADANI ELECTRICITY HUB',
          reference: exp1.voucherNumber,
          direction: 'withdrawal',
          amountMinor: exp1.totalMinor,
          amount: exp1.totalAmount,
          status: 'unmatched',
          createdAt: '2026-12-19T13:00:00.000Z',
        },
      );
    }

    // Recompute customer/supplier subledger balances from transactions so GL === subledger === partner card
    syncPartySubledgerBalances(db, tenant.id);

    // Unused var guard if resolveAccountById imported for extensibility
    void resolveAccountById;
  }
}
