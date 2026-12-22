import type {
  CreditNote,
  DebitNote,
  PaymentMethod,
  PaymentRecord,
  PurchaseBill,
  SalesInvoice,
} from '@/features/billing/types/billing';
import type { Customer } from '@/features/customers/types/customer';
import type {
  AccountingSourceEventType,
  CashBankAccount,
  CashFlowLineItem,
  CashFlowStatementReport,
  CreateManualJournalPayload,
  ExpenseVoucher,
  FinancialStatementsReport,
  FinanceDashboardMetrics,
  FiscalPeriod,
  FiscalPeriodStatus,
  GeneralLedgerResponse,
  GeneralLedgerRow,
  GstTaxReport,
  GstTaxTransactionRow,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  LedgerAccountBalanceView,
  StatementSectionLine,
  SubledgerOpenDocument,
  SubledgerPartyRow,
  SubledgerSummaryReport,
  SystemAccountKey,
  TrialBalanceReport,
  TrialBalanceRow,
} from '@/features/finance/types/accounting';
import type { DispatchRecord } from '@/features/fulfilment/types/fulfilment';
import type { InventoryStock } from '@/features/inventory/types/inventory';
import type { Product } from '@/features/products/types/product';
import type { GoodsReceiptNote, PurchaseOrder } from '@/features/purchasing/types/purchasing';
import type { PurchaseReturn, SalesReturn } from '@/features/returns/types/returns';
import type { SalesOrder } from '@/features/sales/types/sales';
import type { Supplier } from '@/features/suppliers/types/supplier';
import type { Tenant } from '@/types/tenant';
import type { Warehouse } from '@/features/warehouses/types/warehouse';
import { roundMoney } from '@/utils/gst';
import {
  addMinor,
  allocateProportionally,
  fromMinorUnits,
  minorToDecimalString,
  subMinor,
  toMinorUnits,
  validateDoubleEntryLines,
  type MoneyMinor,
} from '@/utils/money';
import { nextDocumentNumber } from './referenceNumbers';

export class AccountingDomainError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export interface AccountingDbView {
  tenants: Tenant[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  warehouses: Warehouse[];
  inventoryStocks: InventoryStock[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceiptNote[];
  purchaseBills: PurchaseBill[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  dispatches: DispatchRecord[];
  payments: PaymentRecord[];
  creditNotes: CreditNote[];
  debitNotes: DebitNote[];
  salesReturns: SalesReturn[];
  purchaseReturns: PurchaseReturn[];
  docSequences: Record<string, number>;
  ledgerAccounts: LedgerAccount[];
  fiscalPeriods: FiscalPeriod[];
  journalEntries: JournalEntry[];
  cashBankAccounts: CashBankAccount[];
  bankStatementLines: import('@/features/finance/types/accounting').BankStatementLine[];
  expenseVouchers: ExpenseVoucher[];
  wacByInventoryKey: Record<string, MoneyMinor>;
}

export function inventoryCostKey(
  tenantId: string,
  productId: string,
  variantId?: string | null,
): string {
  return `${tenantId}:${productId}:${variantId ?? 'base'}`;
}

export function getInventoryWacMinor(
  db: AccountingDbView,
  tenantId: string,
  productId: string,
  variantId?: string | null,
): MoneyMinor {
  const key = inventoryCostKey(tenantId, productId, variantId);
  if (db.wacByInventoryKey[key] !== undefined) {
    return db.wacByInventoryKey[key]!;
  }
  const product = db.products.find((p) => p.id === productId && p.tenantId === tenantId);
  const variant = variantId ? product?.variants.find((v) => v.id === variantId) : undefined;
  const fallback = toMinorUnits(variant?.purchasePrice ?? product?.purchasePrice ?? 0);
  db.wacByInventoryKey[key] = fallback;
  return fallback;
}

/**
 * Call BEFORE postGrnReceiptToInventory mutates stock quantities so existing sellable
 * inventory quantity reflects pre-receipt balance cleanly.
 */
export function updateWacOnGrnReceipt(
  db: AccountingDbView,
  tenantId: string,
  items: ReadonlyArray<{
    productId: string;
    variantId?: string | null;
    acceptedQuantity: number;
    unitCost: number;
  }>,
): void {
  for (const item of items) {
    if (item.acceptedQuantity <= 0) continue;
    const key = inventoryCostKey(tenantId, item.productId, item.variantId);
    const oldWac = getInventoryWacMinor(db, tenantId, item.productId, item.variantId);
    const existingQty = db.inventoryStocks
      .filter(
        (s) =>
          s.tenantId === tenantId &&
          s.productId === item.productId &&
          (s.variantId ?? null) === (item.variantId ?? null),
      )
      .reduce((acc, s) => acc + s.availableQuantity + s.reservedQuantity, 0);

    const newUnitMinor = toMinorUnits(item.unitCost);
    const totalQty = existingQty + item.acceptedQuantity;
    if (totalQty > 0) {
      db.wacByInventoryKey[key] = Math.round(
        (existingQty * oldWac + item.acceptedQuantity * newUnitMinor) / totalQty,
      );
    }
  }
}

export function resolveSystemAccount(
  db: AccountingDbView,
  tenantId: string,
  systemKey: SystemAccountKey,
): LedgerAccount {
  const acc = db.ledgerAccounts.find(
    (a) => a.tenantId === tenantId && a.systemKey === systemKey,
  );
  if (!acc) {
    throw new AccountingDomainError(
      500,
      'MISSING_SYSTEM_ACCOUNT',
      `System control account "${systemKey}" is not configured for tenant ${tenantId}.`,
    );
  }
  return acc;
}

export function resolveAccountById(
  db: AccountingDbView,
  tenantId: string,
  accountId: string,
): LedgerAccount {
  const acc = db.ledgerAccounts.find((a) => a.id === accountId && a.tenantId === tenantId);
  if (!acc) {
    throw new AccountingDomainError(404, 'ACCOUNT_NOT_FOUND', 'Ledger account does not exist in active tenant.');
  }
  return acc;
}

export function resolvePeriodForDate(
  db: AccountingDbView,
  tenantId: string,
  entryDate: string,
): FiscalPeriod {
  const dateOnly = entryDate.slice(0, 10);
  const period = db.fiscalPeriods.find(
    (p) => p.tenantId === tenantId && dateOnly >= p.startDate && dateOnly <= p.endDate,
  );
  if (!period) {
    throw new AccountingDomainError(
      409,
      'FISCAL_PERIOD_NOT_FOUND',
      `No fiscal period exists covering date ${dateOnly}. Open or configure the fiscal period first.`,
    );
  }
  return period;
}

export function assertPeriodAllowsPosting(
  period: FiscalPeriod,
  allowSoftClosedOverride = false,
): void {
  if (period.status === 'closed') {
    throw new AccountingDomainError(
      409,
      'FISCAL_PERIOD_CLOSED',
      `Fiscal period "${period.name}" (${period.code}) is closed; posting or reversing into it is blocked.`,
    );
  }
  if (period.status === 'soft_closed' && !allowSoftClosedOverride) {
    throw new AccountingDomainError(
      409,
      'FISCAL_PERIOD_SOFT_CLOSED',
      `Fiscal period "${period.name}" (${period.code}) is soft-closed; period override permission is required to post.`,
    );
  }
}

export interface CreateAndPostJournalParams {
  entryDate: string;
  entryKind: JournalEntry['entryKind'];
  sourceEventType: AccountingSourceEventType;
  sourceEventId?: string;
  sourceDocumentNumber?: string;
  idempotencyKey: string;
  reference?: string;
  memo: string;
  actorName: string;
  postImmediately: boolean;
  isSystemPosting: boolean;
  allowSoftClosedOverride?: boolean;
  reversedJournalId?: string;
  reversedJournalNumber?: string;
  reversalReason?: string;
  createdAtOverride?: string;
  lines: Array<{
    accountId: string;
    debitMinor: MoneyMinor;
    creditMinor: MoneyMinor;
    description?: string;
    partyType?: 'customer' | 'supplier';
    partyId?: string;
    partyName?: string;
  }>;
}

export function createJournalEntryRecord(
  db: AccountingDbView,
  tenantId: string,
  params: CreateAndPostJournalParams,
): JournalEntry {
  // 1. Idempotency guard against duplicate automated event posting
  const existing = db.journalEntries.find(
    (j) => j.tenantId === tenantId && j.idempotencyKey === params.idempotencyKey,
  );
  if (existing) {
    return existing;
  }

  // 2. Fiscal period gate (only enforced when posting, or validate period exists for drafts too)
  const period = resolvePeriodForDate(db, tenantId, params.entryDate);
  if (params.postImmediately) {
    assertPeriodAllowsPosting(period, params.allowSoftClosedOverride);
  }

  // 3. Validate lines & construct enriched GL lines
  if (!params.lines || params.lines.length < 2) {
    throw new AccountingDomainError(
      422,
      'JOURNAL_LINES_REQUIRED',
      'A double-entry journal must contain at least two lines.',
    );
  }

  const builtLines: JournalLine[] = [];
  for (let i = 0; i < params.lines.length; i += 1) {
    const raw = params.lines[i]!;
    const account = resolveAccountById(db, tenantId, raw.accountId);
    if (!account.isActive) {
      throw new AccountingDomainError(
        400,
        'ACCOUNT_INACTIVE',
        `Account ${account.code} (${account.name}) is inactive and cannot receive postings.`,
      );
    }
    if (!params.isSystemPosting && !account.allowDirectPosting) {
      throw new AccountingDomainError(
        400,
        'SYSTEM_CONTROL_ACCOUNT_RESTRICTED',
        `Account ${account.code} (${account.name}) is a system control account; post through invoices, bills, payments, or inventory workflows.`,
      );
    }

    const debitMinor = Math.round(raw.debitMinor);
    const creditMinor = Math.round(raw.creditMinor);
    if (debitMinor < 0 || creditMinor < 0 || (debitMinor === 0 && creditMinor === 0)) {
      throw new AccountingDomainError(
        422,
        'INVALID_LINE_AMOUNT',
        `Line ${i + 1} (${account.code}) must have a positive debit or credit amount.`,
      );
    }
    if (debitMinor > 0 && creditMinor > 0) {
      throw new AccountingDomainError(
        422,
        'LINE_BOTH_DR_CR',
        `Line ${i + 1} (${account.code}) cannot have both debit and credit populated.`,
      );
    }

    builtLines.push({
      id: `jl-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
      lineNumber: i + 1,
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      accountType: account.accountType,
      debitMinor,
      creditMinor,
      debitAmount: minorToDecimalString(debitMinor),
      creditAmount: minorToDecimalString(creditMinor),
      description: raw.description?.trim() || undefined,
      partyType: raw.partyType,
      partyId: raw.partyId,
      partyName: raw.partyName,
    });
  }

  // 4. Exact double-entry paisa check
  const validation = validateDoubleEntryLines(builtLines);
  if (!validation.balanced) {
    throw new AccountingDomainError(
      422,
      'JOURNAL_UNBALANCED',
      `Double-entry check failed: debits (${minorToDecimalString(validation.totalDebitMinor)}) do not equal credits (${minorToDecimalString(validation.totalCreditMinor)}). Variance: ${minorToDecimalString(validation.varianceMinor)}.`,
    );
  }

  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const nowIso = params.createdAtOverride ?? new Date().toISOString();
  const journalNumber = nextDocumentNumber(db.docSequences, tenantId, 'JE');

  const entry: JournalEntry = {
    id: `je-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    tenantId,
    journalNumber,
    entryDate: params.entryDate.slice(0, 10),
    periodId: period.id,
    periodName: period.name,
    status: params.postImmediately ? 'posted' : 'draft',
    entryKind: params.entryKind,
    reference: params.reference?.trim() || undefined,
    memo: params.memo.trim(),
    sourceEventType: params.sourceEventType,
    sourceEventId: params.sourceEventId,
    sourceDocumentNumber: params.sourceDocumentNumber,
    idempotencyKey: params.idempotencyKey,
    reversedJournalId: params.reversedJournalId,
    reversedJournalNumber: params.reversedJournalNumber,
    reversalReason: params.reversalReason,
    lines: builtLines,
    totalDebitMinor: validation.totalDebitMinor,
    totalCreditMinor: validation.totalCreditMinor,
    totalDebit: minorToDecimalString(validation.totalDebitMinor),
    totalCredit: minorToDecimalString(validation.totalCreditMinor),
    currency,
    auditTrail: [
      {
        id: `jlog-${Date.now()}`,
        action: params.postImmediately ? 'posted' : 'created',
        actorName: params.actorName,
        details: params.postImmediately
          ? `Created and posted ${journalNumber} (${params.sourceEventType}).`
          : `Saved draft journal ${journalNumber}.`,
        timestamp: nowIso,
      },
    ],
    createdByName: params.actorName,
    postedByName: params.postImmediately ? params.actorName : undefined,
    postedAt: params.postImmediately ? nowIso : undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.journalEntries.unshift(entry);
  return entry;
}

export function postDraftJournal(
  db: AccountingDbView,
  tenantId: string,
  journalId: string,
  actorName: string,
  allowSoftClosedOverride = false,
): JournalEntry {
  const journal = db.journalEntries.find((j) => j.id === journalId && j.tenantId === tenantId);
  if (!journal) {
    throw new AccountingDomainError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
  }
  if (journal.status !== 'draft') {
    throw new AccountingDomainError(
      409,
      'JOURNAL_NOT_DRAFT',
      `Only draft journals can be posted (current status: "${journal.status}").`,
    );
  }

  const period = resolvePeriodForDate(db, tenantId, journal.entryDate);
  assertPeriodAllowsPosting(period, allowSoftClosedOverride);

  const validation = validateDoubleEntryLines(journal.lines);
  if (!validation.balanced) {
    throw new AccountingDomainError(
      422,
      'JOURNAL_UNBALANCED',
      'Cannot post unbalanced journal entry.',
    );
  }

  const nowIso = new Date().toISOString();
  journal.periodId = period.id;
  journal.periodName = period.name;
  journal.status = 'posted';
  journal.postedByName = actorName;
  journal.postedAt = nowIso;
  journal.updatedAt = nowIso;
  journal.auditTrail.push({
    id: `jlog-${Date.now()}`,
    action: 'posted',
    actorName,
    details: `Posted journal ${journal.journalNumber} into ${period.name}.`,
    timestamp: nowIso,
  });

  return journal;
}

export function reversePostedJournal(
  db: AccountingDbView,
  tenantId: string,
  journalId: string,
  actorName: string,
  reversalDate: string,
  reason: string,
  allowSoftClosedOverride = false,
): { original: JournalEntry; reversal: JournalEntry } {
  const original = db.journalEntries.find((j) => j.id === journalId && j.tenantId === tenantId);
  if (!original) {
    throw new AccountingDomainError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
  }
  if (original.status === 'draft') {
    throw new AccountingDomainError(
      409,
      'CANNOT_REVERSE_DRAFT',
      'Draft journals are not posted to the ledger; edit or discard the draft instead.',
    );
  }
  if (original.status === 'reversed' || original.reversedByJournalId) {
    throw new AccountingDomainError(
      409,
      'JOURNAL_ALREADY_REVERSED',
      `Journal ${original.journalNumber} has already been reversed (${original.reversedByJournalNumber ?? 'linked'}).`,
    );
  }

  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AccountingDomainError(400, 'REVERSAL_REASON_REQUIRED', 'Enter a reason for reversing this journal entry.');
  }

  const reversal = createJournalEntryRecord(db, tenantId, {
    entryDate: reversalDate,
    entryKind: 'reversal',
    sourceEventType: 'journal_reversal',
    sourceEventId: original.id,
    sourceDocumentNumber: original.journalNumber,
    idempotencyKey: `reversal:${original.id}`,
    reference: `REV-${original.journalNumber}`,
    memo: `Reversal of ${original.journalNumber}: ${cleanReason}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    allowSoftClosedOverride,
    reversedJournalId: original.id,
    reversedJournalNumber: original.journalNumber,
    reversalReason: cleanReason,
    lines: original.lines.map((line) => ({
      accountId: line.accountId,
      debitMinor: line.creditMinor,
      creditMinor: line.debitMinor,
      description: `Reversal — ${line.description ?? original.memo}`,
      partyType: line.partyType,
      partyId: line.partyId,
      partyName: line.partyName,
    })),
  });

  const nowIso = new Date().toISOString();
  original.status = 'reversed';
  original.reversedByJournalId = reversal.id;
  original.reversedByJournalNumber = reversal.journalNumber;
  original.reversalReason = cleanReason;
  original.updatedAt = nowIso;
  original.auditTrail.push({
    id: `jlog-${Date.now()}-rev`,
    action: 'reversed',
    actorName,
    details: `Reversed via ${reversal.journalNumber} on ${reversal.entryDate}: ${cleanReason}`,
    timestamp: nowIso,
  });

  return { original, reversal };
}

export function createManualJournal(
  db: AccountingDbView,
  tenantId: string,
  actorName: string,
  payload: CreateManualJournalPayload,
): JournalEntry {
  const idempotencyKey = payload.idempotencyKey?.trim()
    ? `manual:${tenantId}:${payload.idempotencyKey.trim()}`
    : `manual:${Date.now()}:${Math.floor(Math.random() * 10000)}`;

  return createJournalEntryRecord(db, tenantId, {
    entryDate: payload.entryDate,
    entryKind: 'standard',
    sourceEventType: 'manual',
    idempotencyKey,
    reference: payload.reference,
    memo: payload.memo,
    actorName,
    postImmediately: Boolean(payload.postImmediately),
    isSystemPosting: false,
    allowSoftClosedOverride: payload.allowSoftClosedOverride,
    lines: payload.lines.map((l) => {
      let partyName: string | undefined;
      if (l.partyType === 'customer' && l.partyId) {
        const cust = db.customers.find((c) => c.id === l.partyId && c.tenantId === tenantId);
        if (!cust) {
          throw new AccountingDomainError(
            404,
            'CUSTOMER_NOT_FOUND',
            'Linked customer does not belong to the active business.',
          );
        }
        partyName = cust.name;
      } else if (l.partyType === 'supplier' && l.partyId) {
        const sup = db.suppliers.find((s) => s.id === l.partyId && s.tenantId === tenantId);
        if (!sup) {
          throw new AccountingDomainError(
            404,
            'SUPPLIER_NOT_FOUND',
            'Linked supplier does not belong to the active business.',
          );
        }
        partyName = sup.name;
      }
      return {
        accountId: l.accountId,
        debitMinor: toMinorUnits(l.debitAmount),
        creditMinor: toMinorUnits(l.creditAmount),
        description: l.description,
        partyType: l.partyType,
        partyId: l.partyId,
        partyName,
      };
    }),
  });
}

// ================== AUTOMATED SUBLEDGER EVENT POSTINGS ==================

function getTenantTaxRegime(db: AccountingDbView, tenantId: string) {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  return tenant?.registration.taxRegistrationType ?? 'Regular GST';
}

export function postPartyOpeningBalanceJournal(
  db: AccountingDbView,
  tenantId: string,
  params: {
    partyType: 'customer' | 'supplier';
    partyId: string;
    partyCode: string;
    partyName: string;
    openingBalance: number;
    entryDate?: string;
  },
  actorName: string,
): JournalEntry | null {
  const minor = toMinorUnits(params.openingBalance);
  if (minor <= 0) return null;

  const openEqAcc = resolveSystemAccount(db, tenantId, 'opening_balance_equity');
  const controlAcc = resolveSystemAccount(
    db,
    tenantId,
    params.partyType === 'customer' ? 'accounts_receivable' : 'accounts_payable',
  );
  const entryDate = params.entryDate || new Date().toISOString().slice(0, 10);

  return createJournalEntryRecord(db, tenantId, {
    entryDate,
    entryKind: 'opening',
    sourceEventType: 'opening_balance',
    sourceEventId: params.partyId,
    sourceDocumentNumber: `OPEN-${params.partyCode}`,
    idempotencyKey: `opening_party:${params.partyType}:${params.partyId}`,
    reference: params.partyCode,
    memo: `Opening ${params.partyType === 'customer' ? 'receivable' : 'payable'} balance for ${params.partyName}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    allowSoftClosedOverride: true,
    lines:
      params.partyType === 'customer'
        ? [
            {
              accountId: controlAcc.id,
              debitMinor: minor,
              creditMinor: 0,
              description: `Opening AR (${params.partyCode})`,
              partyType: 'customer',
              partyId: params.partyId,
              partyName: params.partyName,
            },
            {
              accountId: openEqAcc.id,
              debitMinor: 0,
              creditMinor: minor,
              description: `Opening equity offset (${params.partyName})`,
            },
          ]
        : [
            {
              accountId: openEqAcc.id,
              debitMinor: minor,
              creditMinor: 0,
              description: `Opening equity offset (${params.partyName})`,
            },
            {
              accountId: controlAcc.id,
              debitMinor: 0,
              creditMinor: minor,
              description: `Opening AP (${params.partyCode})`,
              partyType: 'supplier',
              partyId: params.partyId,
              partyName: params.partyName,
            },
          ],
  });
}

export function postSalesInvoiceJournal(
  db: AccountingDbView,
  tenantId: string,
  invoice: SalesInvoice,
  actorName: string,
  createdAtOverride?: string,
): JournalEntry | null {
  if (invoice.status === 'draft' || invoice.status === 'cancelled') return null;

  const totalMinor = toMinorUnits(invoice.grandTotal);
  if (totalMinor <= 0) return null;

  const regime = getTenantTaxRegime(db, tenantId);
  const cgstMinor = toMinorUnits(invoice.cgstTotal);
  const sgstMinor = toMinorUnits(invoice.sgstTotal);
  const igstMinor = toMinorUnits(invoice.igstTotal);
  const totalTaxMinor = addMinor(cgstMinor, sgstMinor, igstMinor);

  if (regime !== 'Regular GST' && totalTaxMinor > 0) {
    throw new AccountingDomainError(
      400,
      'TAX_REGIME_GST_DISALLOWED',
      `Tenant registration "${regime}" cannot post Indian output GST liability (${minorToDecimalString(totalTaxMinor)}). Issue 0% tax invoices or configure Regular GST.`,
    );
  }

  const arAcc = resolveSystemAccount(db, tenantId, 'accounts_receivable');
  const revAcc = resolveSystemAccount(db, tenantId, 'sales_revenue');
  const chargesAcc = resolveSystemAccount(db, tenantId, 'other_shipping_charges_income');
  const outCgstAcc = resolveSystemAccount(db, tenantId, 'output_cgst');
  const outSgstAcc = resolveSystemAccount(db, tenantId, 'output_sgst');
  const outIgstAcc = resolveSystemAccount(db, tenantId, 'output_igst');
  const roundAcc = resolveSystemAccount(db, tenantId, 'rounding_adjustment');

  const taxableTotalMinor = toMinorUnits(invoice.taxableValue);
  const chargesMinor = toMinorUnits(invoice.additionalCharges);
  const salesRevMinor = Math.max(0, subMinor(taxableTotalMinor, chargesMinor));

  const lines: CreateAndPostJournalParams['lines'] = [
    {
      accountId: arAcc.id,
      debitMinor: totalMinor,
      creditMinor: 0,
      description: `Receivable for ${invoice.invoiceNumber}`,
      partyType: 'customer',
      partyId: invoice.customerId,
      partyName: invoice.customerName,
    },
  ];

  if (salesRevMinor > 0) {
    lines.push({
      accountId: revAcc.id,
      debitMinor: 0,
      creditMinor: salesRevMinor,
      description: `Wholesale goods revenue (${invoice.invoiceNumber})`,
    });
  }
  if (chargesMinor > 0) {
    lines.push({
      accountId: chargesAcc.id,
      debitMinor: 0,
      creditMinor: chargesMinor,
      description: `Additional freight/handling charges (${invoice.invoiceNumber})`,
    });
  }
  if (cgstMinor > 0) {
    lines.push({ accountId: outCgstAcc.id, debitMinor: 0, creditMinor: cgstMinor, description: 'Output CGST' });
  }
  if (sgstMinor > 0) {
    lines.push({ accountId: outSgstAcc.id, debitMinor: 0, creditMinor: sgstMinor, description: 'Output SGST' });
  }
  if (igstMinor > 0) {
    lines.push({ accountId: outIgstAcc.id, debitMinor: 0, creditMinor: igstMinor, description: 'Output IGST' });
  }

  const credited = addMinor(salesRevMinor, chargesMinor, cgstMinor, sgstMinor, igstMinor);
  const roundResidual = subMinor(totalMinor, credited);
  if (roundResidual > 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: 0, creditMinor: roundResidual, description: 'Invoice round-off credit' });
  } else if (roundResidual < 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: Math.abs(roundResidual), creditMinor: 0, description: 'Invoice round-off debit' });
  }

  return createJournalEntryRecord(db, tenantId, {
    entryDate: invoice.invoiceDate,
    entryKind: 'automated',
    sourceEventType: 'sales_invoice',
    sourceEventId: invoice.id,
    sourceDocumentNumber: invoice.invoiceNumber,
    idempotencyKey: `sales_invoice:${invoice.id}`,
    reference: invoice.orderNumber,
    memo: `Tax Invoice ${invoice.invoiceNumber} issued to ${invoice.customerName}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines,
  });
}

export function postGrnReceiptJournal(
  db: AccountingDbView,
  tenantId: string,
  grn: GoodsReceiptNote,
  actorName: string,
  createdAtOverride?: string,
): JournalEntry | null {
  let receivedMinor = 0;
  for (const item of grn.items) {
    if (item.acceptedQuantity > 0) {
      receivedMinor = addMinor(receivedMinor, Math.round(item.acceptedQuantity * toMinorUnits(item.unitCost)));
    }
  }
  if (receivedMinor <= 0) return null;

  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');
  const grniAcc = resolveSystemAccount(db, tenantId, 'grn_clearing');

  return createJournalEntryRecord(db, tenantId, {
    entryDate: grn.receivedDate,
    entryKind: 'automated',
    sourceEventType: 'grn_receipt',
    sourceEventId: grn.id,
    sourceDocumentNumber: grn.grnNumber,
    idempotencyKey: `grn:${grn.id}`,
    reference: grn.poNumber,
    memo: `Inventory received at ${grn.warehouseName} under ${grn.grnNumber} (${grn.supplierName})`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines: [
      {
        accountId: invAcc.id,
        debitMinor: receivedMinor,
        creditMinor: 0,
        description: `Accepted stock valuation for ${grn.grnNumber}`,
      },
      {
        accountId: grniAcc.id,
        debitMinor: 0,
        creditMinor: receivedMinor,
        description: `Unbilled GRN liability for ${grn.poNumber}`,
        partyType: 'supplier',
        partyId: grn.supplierId,
        partyName: grn.supplierName,
      },
    ],
  });
}

export function postPurchaseBillJournal(
  db: AccountingDbView,
  tenantId: string,
  bill: PurchaseBill,
  actorName: string,
  createdAtOverride?: string,
): JournalEntry | null {
  if (bill.status === 'draft' || bill.status === 'cancelled') return null;

  const totalMinor = toMinorUnits(bill.grandTotal);
  if (totalMinor <= 0) return null;

  const apAcc = resolveSystemAccount(db, tenantId, 'accounts_payable');
  const grniAcc = resolveSystemAccount(db, tenantId, 'grn_clearing');
  const freightAcc = resolveAccountByCodeOrSystem(db, tenantId, '5500', 'purchase_price_variance');
  const varianceAcc = resolveSystemAccount(db, tenantId, 'purchase_price_variance');
  const inCgstAcc = resolveSystemAccount(db, tenantId, 'input_cgst');
  const inSgstAcc = resolveSystemAccount(db, tenantId, 'input_sgst');
  const inIgstAcc = resolveSystemAccount(db, tenantId, 'input_igst');
  const roundAcc = resolveSystemAccount(db, tenantId, 'rounding_adjustment');

  // Clear exact GRN value associated with linked GRNs
  const linkedGrns = db.grns.filter((g) => g.tenantId === tenantId && bill.grnIds.includes(g.id));
  let grnClearingMinor = 0;
  for (const g of linkedGrns) {
    for (const item of g.items) {
      if (item.acceptedQuantity > 0) {
        grnClearingMinor = addMinor(grnClearingMinor, Math.round(item.acceptedQuantity * toMinorUnits(item.unitCost)));
      }
    }
  }
  const billTaxableMinor = toMinorUnits(bill.taxableValue);
  const additionalChargesMinor = toMinorUnits(bill.additionalCharges);
  const billItemsTaxableMinor = Math.max(0, subMinor(billTaxableMinor, additionalChargesMinor));
  if (grnClearingMinor === 0) grnClearingMinor = billItemsTaxableMinor;

  const cgstMinor = toMinorUnits(bill.cgstTotal);
  const sgstMinor = toMinorUnits(bill.sgstTotal);
  const igstMinor = toMinorUnits(bill.igstTotal);
  const regime = getTenantTaxRegime(db, tenantId);
  const totalTaxMinor = addMinor(cgstMinor, sgstMinor, igstMinor);
  if (regime === 'VAT / International' && totalTaxMinor > 0) {
    throw new AccountingDomainError(
      400,
      'UNSUPPORTED_TAX_REGIME',
      'VAT / International tenants cannot post Indian CGST/SGST/IGST accounts; use 0% tax lines or configure Regular GST.',
    );
  }
  const claimItc = regime === 'Regular GST';

  const lines: CreateAndPostJournalParams['lines'] = [];
  if (grnClearingMinor > 0) {
    lines.push({
      accountId: grniAcc.id,
      debitMinor: grnClearingMinor,
      creditMinor: 0,
      description: `Clear GRN receipt(s) ${bill.grnNumbers.join(', ')}`,
      partyType: 'supplier',
      partyId: bill.supplierId,
      partyName: bill.supplierName,
    });
  }
  if (additionalChargesMinor > 0) {
    lines.push({
      accountId: freightAcc.id,
      debitMinor: additionalChargesMinor,
      creditMinor: 0,
      description: `Supplier freight/handling charges (${bill.billNumber})`,
    });
  }

  const varianceMinor = subMinor(billItemsTaxableMinor, grnClearingMinor);
  if (varianceMinor > 0) {
    lines.push({
      accountId: varianceAcc.id,
      debitMinor: varianceMinor,
      creditMinor: 0,
      description: 'Purchase price variance vs GRN',
    });
  } else if (varianceMinor < 0) {
    lines.push({
      accountId: varianceAcc.id,
      debitMinor: 0,
      creditMinor: Math.abs(varianceMinor),
      description: 'Purchase price savings vs GRN',
    });
  }

  const nonItcTaxMinor = claimItc ? 0 : addMinor(cgstMinor, sgstMinor, igstMinor);
  if (claimItc) {
    if (cgstMinor > 0) lines.push({ accountId: inCgstAcc.id, debitMinor: cgstMinor, creditMinor: 0, description: 'Input CGST ITC' });
    if (sgstMinor > 0) lines.push({ accountId: inSgstAcc.id, debitMinor: sgstMinor, creditMinor: 0, description: 'Input SGST ITC' });
    if (igstMinor > 0) lines.push({ accountId: inIgstAcc.id, debitMinor: igstMinor, creditMinor: 0, description: 'Input IGST ITC' });
  } else if (nonItcTaxMinor > 0) {
    lines.push({
      accountId: varianceAcc.id,
      debitMinor: nonItcTaxMinor,
      creditMinor: 0,
      description: 'Non-creditable purchase GST absorbed in purchase cost',
    });
  }

  lines.push({
    accountId: apAcc.id,
    debitMinor: 0,
    creditMinor: totalMinor,
    description: `Payable for supplier invoice ${bill.supplierInvoiceNumber}`,
    partyType: 'supplier',
    partyId: bill.supplierId,
    partyName: bill.supplierName,
  });

  // Net round-off residual ensures totalDebit === totalCredit strictly
  const sumDebits = addMinor(grnClearingMinor, additionalChargesMinor, Math.max(0, varianceMinor), claimItc ? addMinor(cgstMinor, sgstMinor, igstMinor) : nonItcTaxMinor);
  const sumCredits = addMinor(totalMinor, varianceMinor < 0 ? Math.abs(varianceMinor) : 0);
  const diff = subMinor(sumDebits, sumCredits);
  if (diff > 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: 0, creditMinor: diff, description: 'Bill rounding credit' });
  } else if (diff < 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: Math.abs(diff), creditMinor: 0, description: 'Bill rounding debit' });
  }

  return createJournalEntryRecord(db, tenantId, {
    entryDate: bill.supplierInvoiceDate,
    entryKind: 'automated',
    sourceEventType: 'purchase_bill',
    sourceEventId: bill.id,
    sourceDocumentNumber: bill.billNumber,
    idempotencyKey: `purchase_bill:${bill.id}`,
    reference: bill.supplierInvoiceNumber,
    memo: `Purchase Bill ${bill.billNumber} recorded for ${bill.supplierName}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines,
  });
}

function resolveAccountByCodeOrSystem(
  db: AccountingDbView,
  tenantId: string,
  code: string,
  fallbackSystemKey: SystemAccountKey,
): LedgerAccount {
  return (
    db.ledgerAccounts.find((a) => a.tenantId === tenantId && a.code === code) ??
    resolveSystemAccount(db, tenantId, fallbackSystemKey)
  );
}

export function resolvePaymentCashBankAccount(
  db: AccountingDbView,
  tenantId: string,
  paymentMethod: PaymentMethod,
  explicitCashBankId?: string,
): CashBankAccount {
  if (explicitCashBankId) {
    const found = db.cashBankAccounts.find(
      (b) => b.id === explicitCashBankId && b.tenantId === tenantId && b.status === 'active',
    );
    if (found) return found;
  }
  const preferredKind = paymentMethod === 'Cash' ? 'cash' : 'bank';
  const match =
    db.cashBankAccounts.find(
      (b) => b.tenantId === tenantId && b.accountKind === preferredKind && b.isDefault && b.status === 'active',
    ) ??
    db.cashBankAccounts.find(
      (b) => b.tenantId === tenantId && b.accountKind === preferredKind && b.status === 'active',
    ) ??
    db.cashBankAccounts.find((b) => b.tenantId === tenantId && b.status === 'active');

  if (!match) {
    throw new AccountingDomainError(
      500,
      'NO_PAYMENT_ACCOUNT',
      'No active Cash or Bank account is configured for this business.',
    );
  }
  return match;
}

export function postPaymentJournal(
  db: AccountingDbView,
  tenantId: string,
  payment: PaymentRecord,
  actorName: string,
  createdAtOverride?: string,
): JournalEntry | null {
  const amountMinor = toMinorUnits(payment.amount);
  if (amountMinor <= 0) return null;

  const bankOrCash = resolvePaymentCashBankAccount(
    db,
    tenantId,
    payment.paymentMethod,
    payment.paymentAccountId,
  );
  payment.paymentAccountId = bankOrCash.id;
  payment.paymentAccountName = bankOrCash.accountName;

  if (payment.direction === 'inbound_customer') {
    const arAcc = resolveSystemAccount(db, tenantId, 'accounts_receivable');
    return createJournalEntryRecord(db, tenantId, {
      entryDate: payment.paymentDate,
      entryKind: 'automated',
      sourceEventType: 'customer_payment',
      sourceEventId: payment.id,
      sourceDocumentNumber: payment.paymentReference,
      idempotencyKey: `payment:${payment.id}`,
      reference: payment.documentNumber,
      memo: `Customer receipt ${payment.paymentReference} from ${payment.partyName} (${payment.paymentMethod})`,
      actorName,
      postImmediately: true,
      isSystemPosting: true,
      createdAtOverride,
      lines: [
        {
          accountId: bankOrCash.glAccountId,
          debitMinor: amountMinor,
          creditMinor: 0,
          description: `Deposit into ${bankOrCash.accountName} (${payment.paymentReference})`,
        },
        {
          accountId: arAcc.id,
          debitMinor: 0,
          creditMinor: amountMinor,
          description: `Receipt applied to ${payment.documentNumber}`,
          partyType: 'customer',
          partyId: payment.partyId,
          partyName: payment.partyName,
        },
      ],
    });
  }

  const apAcc = resolveSystemAccount(db, tenantId, 'accounts_payable');
  return createJournalEntryRecord(db, tenantId, {
    entryDate: payment.paymentDate,
    entryKind: 'automated',
    sourceEventType: 'supplier_payment',
    sourceEventId: payment.id,
    sourceDocumentNumber: payment.paymentReference,
    idempotencyKey: `payment:${payment.id}`,
    reference: payment.documentNumber,
    memo: `Supplier payout ${payment.paymentReference} to ${payment.partyName} (${payment.paymentMethod})`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines: [
      {
        accountId: apAcc.id,
        debitMinor: amountMinor,
        creditMinor: 0,
        description: `Settlement applied to ${payment.documentNumber}`,
        partyType: 'supplier',
        partyId: payment.partyId,
        partyName: payment.partyName,
      },
      {
        accountId: bankOrCash.glAccountId,
        debitMinor: 0,
        creditMinor: amountMinor,
        description: `Disbursement from ${bankOrCash.accountName} (${payment.paymentReference})`,
      },
    ],
  });
}

export function postDispatchCogsJournal(
  db: AccountingDbView,
  tenantId: string,
  dispatch: DispatchRecord,
  actorName: string,
  isReplacementOrder = false,
  createdAtOverride?: string,
): JournalEntry | null {
  let cogsMinor = 0;
  for (const item of dispatch.items) {
    const unitWacMinor = getInventoryWacMinor(db, tenantId, item.productId, item.variantId);
    cogsMinor = addMinor(cogsMinor, Math.round(item.dispatchQuantity * unitWacMinor));
  }
  if (cogsMinor <= 0) return null;

  const expAcc = resolveSystemAccount(
    db,
    tenantId,
    isReplacementOrder ? 'warranty_replacement_expense' : 'cogs',
  );
  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');

  return createJournalEntryRecord(db, tenantId, {
    entryDate: dispatch.dispatchDate,
    entryKind: 'automated',
    sourceEventType: 'dispatch_cogs',
    sourceEventId: dispatch.id,
    sourceDocumentNumber: dispatch.shipmentNumber,
    idempotencyKey: `dispatch_cogs:${dispatch.id}`,
    reference: dispatch.orderNumber,
    memo: isReplacementOrder
      ? `Replacement shipment ${dispatch.shipmentNumber} expensed to Warranty/Replacement`
      : `COGS recognized for dispatch ${dispatch.shipmentNumber} (${dispatch.customerName})`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines: [
      {
        accountId: expAcc.id,
        debitMinor: cogsMinor,
        creditMinor: 0,
        description: `${dispatch.shipmentNumber} outbound inventory cost`,
      },
      {
        accountId: invAcc.id,
        debitMinor: 0,
        creditMinor: cogsMinor,
        description: `Inventory reduction from ${dispatch.warehouseName}`,
      },
    ],
  });
}

export function postCreditNoteJournal(
  db: AccountingDbView,
  tenantId: string,
  creditNote: CreditNote,
  actorName: string,
  createdAtOverride?: string,
): JournalEntry | null {
  const totalMinor = toMinorUnits(creditNote.grandTotal);
  if (totalMinor <= 0) return null;

  const regime = getTenantTaxRegime(db, tenantId);
  const taxableMinor = toMinorUnits(creditNote.taxableValue);
  const cgstMinor = toMinorUnits(creditNote.cgstTotal);
  const sgstMinor = toMinorUnits(creditNote.sgstTotal);
  const igstMinor = toMinorUnits(creditNote.igstTotal);
  const totalTaxMinor = addMinor(cgstMinor, sgstMinor, igstMinor);

  if (regime !== 'Regular GST' && totalTaxMinor > 0) {
    throw new AccountingDomainError(
      400,
      'TAX_REGIME_GST_DISALLOWED',
      `Tenant registration "${regime}" cannot reverse Indian output GST (${minorToDecimalString(totalTaxMinor)}).`,
    );
  }

  const arAcc = resolveSystemAccount(db, tenantId, 'accounts_receivable');
  const returnsContraAcc = resolveSystemAccount(db, tenantId, 'sales_returns_allowance');
  const outCgstAcc = resolveSystemAccount(db, tenantId, 'output_cgst');
  const outSgstAcc = resolveSystemAccount(db, tenantId, 'output_sgst');
  const outIgstAcc = resolveSystemAccount(db, tenantId, 'output_igst');
  const roundAcc = resolveSystemAccount(db, tenantId, 'rounding_adjustment');

  const lines: CreateAndPostJournalParams['lines'] = [];
  if (taxableMinor > 0) {
    lines.push({
      accountId: returnsContraAcc.id,
      debitMinor: taxableMinor,
      creditMinor: 0,
      description: `Sales return allowance (${creditNote.creditNoteNumber})`,
    });
  }
  if (cgstMinor > 0) lines.push({ accountId: outCgstAcc.id, debitMinor: cgstMinor, creditMinor: 0, description: 'Output CGST reversal' });
  if (sgstMinor > 0) lines.push({ accountId: outSgstAcc.id, debitMinor: sgstMinor, creditMinor: 0, description: 'Output SGST reversal' });
  if (igstMinor > 0) lines.push({ accountId: outIgstAcc.id, debitMinor: igstMinor, creditMinor: 0, description: 'Output IGST reversal' });

  lines.push({
    accountId: arAcc.id,
    debitMinor: 0,
    creditMinor: totalMinor,
    description: `Credit applied to customer ${creditNote.customerName}`,
    partyType: 'customer',
    partyId: creditNote.customerId,
    partyName: creditNote.customerName,
  });

  const debited = addMinor(taxableMinor, cgstMinor, sgstMinor, igstMinor);
  const diff = subMinor(totalMinor, debited);
  if (diff > 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: diff, creditMinor: 0, description: 'Credit note rounding' });
  } else if (diff < 0) {
    lines.push({ accountId: roundAcc.id, debitMinor: 0, creditMinor: Math.abs(diff), description: 'Credit note rounding' });
  }

  return createJournalEntryRecord(db, tenantId, {
    entryDate: creditNote.issueDate,
    entryKind: 'automated',
    sourceEventType: 'credit_note',
    sourceEventId: creditNote.id,
    sourceDocumentNumber: creditNote.creditNoteNumber,
    idempotencyKey: `credit_note:${creditNote.id}`,
    reference: creditNote.invoiceNumber ?? creditNote.returnNumber,
    memo: `Credit Note ${creditNote.creditNoteNumber} issued to ${creditNote.customerName}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    createdAtOverride,
    lines,
  });
}

export function postSalesReturnInventoryJournal(
  db: AccountingDbView,
  tenantId: string,
  salesReturn: SalesReturn,
  actorName: string,
): JournalEntry | null {
  let restockMinor = 0;
  let damagedMinor = 0;
  for (const item of salesReturn.items) {
    const unitWac = getInventoryWacMinor(db, tenantId, item.productId, item.variantId);
    const val = Math.round(item.returnedQuantity * unitWac);
    if (item.disposition === 'restock') {
      restockMinor = addMinor(restockMinor, val);
    } else if (item.disposition === 'damaged_inventory') {
      damagedMinor = addMinor(damagedMinor, val);
    }
  }
  const totalMinor = addMinor(restockMinor, damagedMinor);
  if (totalMinor <= 0) return null;

  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');
  const dmgLossAcc = resolveSystemAccount(db, tenantId, 'damaged_inventory_loss');
  const cogsAcc = resolveSystemAccount(db, tenantId, 'cogs');

  const lines: CreateAndPostJournalParams['lines'] = [];
  if (restockMinor > 0) {
    lines.push({
      accountId: invAcc.id,
      debitMinor: restockMinor,
      creditMinor: 0,
      description: `Restocked returned goods (${salesReturn.returnNumber})`,
    });
  }
  if (damagedMinor > 0) {
    lines.push({
      accountId: dmgLossAcc.id,
      debitMinor: damagedMinor,
      creditMinor: 0,
      description: `Damaged return write-off (${salesReturn.returnNumber})`,
    });
  }
  lines.push({
    accountId: cogsAcc.id,
    debitMinor: 0,
    creditMinor: totalMinor,
    description: `COGS recovery for sales return ${salesReturn.returnNumber}`,
  });

  return createJournalEntryRecord(db, tenantId, {
    entryDate: salesReturn.returnDate,
    entryKind: 'automated',
    sourceEventType: 'sales_return_inventory',
    sourceEventId: salesReturn.id,
    sourceDocumentNumber: salesReturn.returnNumber,
    idempotencyKey: `sales_return_inv:${salesReturn.id}`,
    reference: salesReturn.orderNumber,
    memo: `QC Inventory disposition for Sales Return ${salesReturn.returnNumber}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    lines,
  });
}

export function postPurchaseReturnAccounting(
  db: AccountingDbView,
  tenantId: string,
  purchaseReturn: PurchaseReturn,
  debitNote: DebitNote,
  actorName: string,
): { invJournal: JournalEntry | null; dnJournal: JournalEntry | null } {
  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');
  const grniAcc = resolveSystemAccount(db, tenantId, 'grn_clearing');
  const apAcc = resolveSystemAccount(db, tenantId, 'accounts_payable');
  const inCgstAcc = resolveSystemAccount(db, tenantId, 'input_cgst');
  const inSgstAcc = resolveSystemAccount(db, tenantId, 'input_sgst');
  const inIgstAcc = resolveSystemAccount(db, tenantId, 'input_igst');
  const varianceAcc = resolveSystemAccount(db, tenantId, 'purchase_price_variance');
  const roundAcc = resolveSystemAccount(db, tenantId, 'rounding_adjustment');

  let availableCostMinor = 0;
  for (const item of purchaseReturn.items) {
    if (item.deductFrom === 'available') {
      const unitWac = getInventoryWacMinor(db, tenantId, item.productId, item.variantId);
      availableCostMinor = addMinor(availableCostMinor, Math.round(item.returnQuantity * unitWac));
    }
  }

  let invJournal: JournalEntry | null = null;
  if (availableCostMinor > 0) {
    invJournal = createJournalEntryRecord(db, tenantId, {
      entryDate: purchaseReturn.returnDate,
      entryKind: 'automated',
      sourceEventType: 'purchase_return_inventory',
      sourceEventId: purchaseReturn.id,
      sourceDocumentNumber: purchaseReturn.returnNumber,
      idempotencyKey: `purchase_return_inv:${purchaseReturn.id}`,
      reference: purchaseReturn.poNumber,
      memo: `Inventory dispatched back to supplier under ${purchaseReturn.returnNumber}`,
      actorName,
      postImmediately: true,
      isSystemPosting: true,
      lines: [
        {
          accountId: grniAcc.id,
          debitMinor: availableCostMinor,
          creditMinor: 0,
          description: `Supplier return clearing (${purchaseReturn.returnNumber})`,
          partyType: 'supplier',
          partyId: purchaseReturn.supplierId,
          partyName: purchaseReturn.supplierName,
        },
        {
          accountId: invAcc.id,
          debitMinor: 0,
          creditMinor: availableCostMinor,
          description: `Stock deducted from ${purchaseReturn.warehouseName}`,
        },
      ],
    });
  }

  const totalMinor = toMinorUnits(debitNote.grandTotal);
  const taxableMinor = toMinorUnits(debitNote.taxableValue);
  const cgstMinor = toMinorUnits(debitNote.cgstTotal);
  const sgstMinor = toMinorUnits(debitNote.sgstTotal);
  const igstMinor = toMinorUnits(debitNote.igstTotal);
  const regime = getTenantTaxRegime(db, tenantId);
  const totalTaxMinor = addMinor(cgstMinor, sgstMinor, igstMinor);
  if (regime === 'VAT / International' && totalTaxMinor > 0) {
    throw new AccountingDomainError(
      400,
      'UNSUPPORTED_TAX_REGIME',
      'VAT / International tenants cannot post Indian CGST/SGST/IGST accounts on purchase return debit notes.',
    );
  }
  const claimItc = regime === 'Regular GST';

  let dnJournal: JournalEntry | null = null;
  if (totalMinor > 0) {
    const clearingCreditMinor = availableCostMinor > 0 ? availableCostMinor : taxableMinor;
    const lines: CreateAndPostJournalParams['lines'] = [
      {
        accountId: apAcc.id,
        debitMinor: totalMinor,
        creditMinor: 0,
        description: `Debit note reduction for ${debitNote.supplierName}`,
        partyType: 'supplier',
        partyId: debitNote.supplierId,
        partyName: debitNote.supplierName,
      },
      {
        accountId: grniAcc.id,
        debitMinor: 0,
        creditMinor: clearingCreditMinor,
        description: `Clear purchase return ${purchaseReturn.returnNumber}`,
      },
    ];

    const diffBase = subMinor(taxableMinor, clearingCreditMinor);
    if (diffBase > 0) {
      lines.push({ accountId: varianceAcc.id, debitMinor: 0, creditMinor: diffBase, description: 'Return valuation gain' });
    } else if (diffBase < 0) {
      lines.push({ accountId: varianceAcc.id, debitMinor: Math.abs(diffBase), creditMinor: 0, description: 'Return valuation loss' });
    }

    if (claimItc) {
      if (cgstMinor > 0) lines.push({ accountId: inCgstAcc.id, debitMinor: 0, creditMinor: cgstMinor, description: 'Input CGST ITC reversal' });
      if (sgstMinor > 0) lines.push({ accountId: inSgstAcc.id, debitMinor: 0, creditMinor: sgstMinor, description: 'Input SGST ITC reversal' });
      if (igstMinor > 0) lines.push({ accountId: inIgstAcc.id, debitMinor: 0, creditMinor: igstMinor, description: 'Input IGST ITC reversal' });
    } else {
      const nonItc = addMinor(cgstMinor, sgstMinor, igstMinor);
      if (nonItc > 0) {
        lines.push({ accountId: varianceAcc.id, debitMinor: 0, creditMinor: nonItc, description: 'Non-ITC purchase tax reversal' });
      }
    }

    const totalCredits = addMinor(clearingCreditMinor, Math.max(0, diffBase), cgstMinor, sgstMinor, igstMinor);
    const totalDebits = addMinor(totalMinor, diffBase < 0 ? Math.abs(diffBase) : 0);
    const residual = subMinor(totalDebits, totalCredits);
    if (residual > 0) {
      lines.push({ accountId: roundAcc.id, debitMinor: 0, creditMinor: residual, description: 'Debit note rounding' });
    } else if (residual < 0) {
      lines.push({ accountId: roundAcc.id, debitMinor: Math.abs(residual), creditMinor: 0, description: 'Debit note rounding' });
    }

    dnJournal = createJournalEntryRecord(db, tenantId, {
      entryDate: debitNote.issueDate,
      entryKind: 'automated',
      sourceEventType: 'debit_note',
      sourceEventId: debitNote.id,
      sourceDocumentNumber: debitNote.debitNoteNumber,
      idempotencyKey: `debit_note:${debitNote.id}`,
      reference: debitNote.billNumber ?? purchaseReturn.returnNumber,
      memo: `Debit Note ${debitNote.debitNoteNumber} issued to ${debitNote.supplierName}`,
      actorName,
      postImmediately: true,
      isSystemPosting: true,
      lines,
    });
  }

  return { invJournal, dnJournal };
}

export function postInventoryAdjustmentJournal(
  db: AccountingDbView,
  tenantId: string,
  params: {
    movementId: string;
    referenceNumber: string;
    productId: string;
    variantId?: string | null;
    productName: string;
    warehouseName: string;
    quantityDelta: number;
    damagedDelta?: number;
    adjustmentDate: string;
    reason: string;
  },
  actorName: string,
): JournalEntry | null {
  if (params.quantityDelta === 0) return null;
  const wacMinor = getInventoryWacMinor(db, tenantId, params.productId, params.variantId);
  const amountMinor = Math.round(Math.abs(params.quantityDelta) * wacMinor);
  if (amountMinor <= 0) return null;

  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');
  const isDamageWriteOff =
    params.quantityDelta < 0 &&
    (params.reason === 'Damaged goods' || (params.damagedDelta ?? 0) > 0);
  const adjAcc = resolveSystemAccount(
    db,
    tenantId,
    isDamageWriteOff ? 'damaged_inventory_loss' : 'inventory_shrinkage_adjustment',
  );

  const isIncrease = params.quantityDelta > 0;
  return createJournalEntryRecord(db, tenantId, {
    entryDate: params.adjustmentDate,
    entryKind: 'automated',
    sourceEventType: 'inventory_adjustment',
    sourceEventId: params.movementId,
    sourceDocumentNumber: params.referenceNumber,
    idempotencyKey: `inv_adj:${params.movementId}`,
    reference: params.referenceNumber,
    memo: `Inventory adjustment (${params.reason}) on ${params.productName} at ${params.warehouseName}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    lines: isIncrease
      ? [
          { accountId: invAcc.id, debitMinor: amountMinor, creditMinor: 0, description: 'Stock count increase (at WAC)' },
          { accountId: adjAcc.id, debitMinor: 0, creditMinor: amountMinor, description: 'Inventory adjustment recovery' },
        ]
      : [
          { accountId: adjAcc.id, debitMinor: amountMinor, creditMinor: 0, description: `${isDamageWriteOff ? 'Damaged goods write-off' : 'Shrinkage/adjustment'} (${params.reason})` },
          { accountId: invAcc.id, debitMinor: 0, creditMinor: amountMinor, description: 'Inventory asset reduction (at WAC)' },
        ],
  });
}

export function postExpenseVoucherJournal(
  db: AccountingDbView,
  tenantId: string,
  voucher: ExpenseVoucher,
  actorName: string,
  allowSoftClosedOverride = false,
): JournalEntry {
  const regime = getTenantTaxRegime(db, tenantId);
  const voucherTaxTotal = addMinor(voucher.cgstMinor, voucher.sgstMinor, voucher.igstMinor);
  if (regime === 'VAT / International' && voucherTaxTotal > 0) {
    throw new AccountingDomainError(
      400,
      'UNSUPPORTED_TAX_REGIME',
      'VAT / International tax regime cannot post Indian CGST/SGST/IGST lines.',
    );
  }
  const expenseAcc = resolveAccountById(db, tenantId, voucher.categoryAccountId);
  const claimItc = regime === 'Regular GST' && voucher.taxEligibleForItc;
  const inCgstAcc = resolveSystemAccount(db, tenantId, 'input_cgst');
  const inSgstAcc = resolveSystemAccount(db, tenantId, 'input_sgst');
  const inIgstAcc = resolveSystemAccount(db, tenantId, 'input_igst');

  const creditAccId =
    voucher.settlementMode === 'paid_immediately'
      ? resolvePaymentCashBankAccount(db, tenantId, 'Bank Transfer', voucher.paymentAccountId).glAccountId
      : resolveSystemAccount(db, tenantId, 'accounts_payable').id;

  const supplier = voucher.supplierId
    ? db.suppliers.find((s) => s.id === voucher.supplierId && s.tenantId === tenantId)
    : undefined;

  const lines: CreateAndPostJournalParams['lines'] = [];
  if (claimItc) {
    lines.push({
      accountId: expenseAcc.id,
      debitMinor: voucher.taxableMinor,
      creditMinor: 0,
      description: voucher.description,
    });
    if (voucher.cgstMinor > 0) lines.push({ accountId: inCgstAcc.id, debitMinor: voucher.cgstMinor, creditMinor: 0, description: 'Expense Input CGST' });
    if (voucher.sgstMinor > 0) lines.push({ accountId: inSgstAcc.id, debitMinor: voucher.sgstMinor, creditMinor: 0, description: 'Expense Input SGST' });
    if (voucher.igstMinor > 0) lines.push({ accountId: inIgstAcc.id, debitMinor: voucher.igstMinor, creditMinor: 0, description: 'Expense Input IGST' });
  } else {
    lines.push({
      accountId: expenseAcc.id,
      debitMinor: voucher.totalMinor,
      creditMinor: 0,
      description: `${voucher.description}${voucher.gstRate > 0 ? ' (incl. non-ITC tax)' : ''}`,
    });
  }

  lines.push({
    accountId: creditAccId,
    debitMinor: 0,
    creditMinor: voucher.totalMinor,
    description:
      voucher.settlementMode === 'paid_immediately'
        ? `Paid to ${voucher.vendorName}`
        : `Payable to ${voucher.vendorName}`,
    partyType: supplier && voucher.settlementMode === 'accounts_payable' ? 'supplier' : undefined,
    partyId: supplier && voucher.settlementMode === 'accounts_payable' ? supplier.id : undefined,
    partyName: supplier && voucher.settlementMode === 'accounts_payable' ? supplier.name : undefined,
  });

  const journal = createJournalEntryRecord(db, tenantId, {
    entryDate: voucher.expenseDate,
    entryKind: 'automated',
    sourceEventType: 'expense_voucher',
    sourceEventId: voucher.id,
    sourceDocumentNumber: voucher.voucherNumber,
    idempotencyKey: `expense:${voucher.id}`,
    reference: voucher.voucherNumber,
    memo: `Expense ${voucher.voucherNumber} — ${voucher.vendorName}: ${voucher.description}`,
    actorName,
    postImmediately: true,
    isSystemPosting: true,
    allowSoftClosedOverride,
    lines,
  });

  voucher.status = 'posted';
  voucher.postedJournalId = journal.id;
  voucher.postedJournalNumber = journal.journalNumber;
  voucher.updatedAt = new Date().toISOString();

  return journal;
}

// ================== SUBLEDGER BALANCE SYNCHRONIZATION ==================

/**
 * Recompute each customer & supplier `financial.outstandingBalance` directly from
 * opening balance + active invoices/bills - posted payments - issued/applied credit/debit notes
 * + posted accounts_payable expense vouchers so operational credit checks stay aligned with AR/AP.
 */
export function syncPartySubledgerBalances(db: AccountingDbView, tenantId: string): void {
  const activeInvoices = db.salesInvoices.filter(
    (i) => i.tenantId === tenantId && !['draft', 'cancelled'].includes(i.status),
  );
  const postedCreditNotes = db.creditNotes.filter(
    (cn) => cn.tenantId === tenantId && cn.status !== 'draft',
  );

  for (const customer of db.customers) {
    if (customer.tenantId !== tenantId) continue;
    const openMinor = toMinorUnits(customer.financial.openingBalance);
    const invOutstandingMinor = activeInvoices
      .filter((i) => i.customerId === customer.id)
      .reduce((acc, i) => addMinor(acc, toMinorUnits(i.outstandingAmount)), 0);
    const unappliedCnMinor = postedCreditNotes
      .filter((cn) => cn.customerId === customer.id)
      .reduce((acc, cn) => {
        const unapplied = cn.unappliedAmount ?? (!cn.invoiceId ? cn.grandTotal : 0);
        return addMinor(acc, toMinorUnits(unapplied));
      }, 0);
    customer.financial.outstandingBalance = fromMinorUnits(
      subMinor(addMinor(openMinor, invOutstandingMinor), unappliedCnMinor),
    );
  }

  const activeBills = db.purchaseBills.filter(
    (b) => b.tenantId === tenantId && !['draft', 'cancelled'].includes(b.status),
  );
  const postedDebitNotes = db.debitNotes.filter(
    (dn) => dn.tenantId === tenantId && dn.status !== 'draft',
  );
  const apExpenseVouchers = db.expenseVouchers.filter(
    (e) =>
      e.tenantId === tenantId &&
      e.status === 'posted' &&
      e.settlementMode === 'accounts_payable' &&
      Boolean(e.supplierId),
  );

  for (const supplier of db.suppliers) {
    if (supplier.tenantId !== tenantId) continue;
    const openMinor = toMinorUnits(supplier.financial.openingBalance);
    const billOutstandingMinor = activeBills
      .filter((b) => b.supplierId === supplier.id)
      .reduce((acc, b) => addMinor(acc, toMinorUnits(b.outstandingAmount)), 0);
    const apExpMinor = apExpenseVouchers
      .filter((e) => e.supplierId === supplier.id)
      .reduce((acc, e) => addMinor(acc, e.totalMinor), 0);
    const unappliedDnMinor = postedDebitNotes
      .filter((dn) => dn.supplierId === supplier.id)
      .reduce((acc, dn) => {
        const unapplied = dn.unappliedAmount ?? (!dn.purchaseBillId ? dn.grandTotal : 0);
        return addMinor(acc, toMinorUnits(unapplied));
      }, 0);
    supplier.financial.outstandingBalance = fromMinorUnits(
      subMinor(addMinor(openMinor, billOutstandingMinor, apExpMinor), unappliedDnMinor),
    );
  }
}

// ================== DERIVED LEDGER & FINANCIAL REPORTING ==================

/**
 * Only posted journals and original journals marked `'reversed'` (whose reversal contra
 * journal is also `'posted'`) contribute to GL balances. `'draft'` journals never enter the GL.
 */
function getEffectiveGlJournals(
  db: AccountingDbView,
  tenantId: string,
  dateFrom?: string,
  dateTo?: string,
): JournalEntry[] {
  return db.journalEntries.filter((j) => {
    if (j.tenantId !== tenantId) return false;
    if (j.status === 'draft') return false;
    if (dateFrom && j.entryDate < dateFrom) return false;
    if (dateTo && j.entryDate > dateTo) return false;
    return true;
  });
}

function signedBalanceForAccount(
  account: Pick<LedgerAccount, 'normalBalance'>,
  debitMinor: MoneyMinor,
  creditMinor: MoneyMinor,
): MoneyMinor {
  return account.normalBalance === 'debit'
    ? subMinor(debitMinor, creditMinor)
    : subMinor(creditMinor, debitMinor);
}

export function buildLedgerAccountsWithBalances(
  db: AccountingDbView,
  tenantId: string,
): LedgerAccountBalanceView[] {
  const accounts = db.ledgerAccounts
    .filter((a) => a.tenantId === tenantId)
    .sort((a, b) => a.code.localeCompare(b.code));
  const glJournals = getEffectiveGlJournals(db, tenantId);

  const debitMap = new Map<string, MoneyMinor>();
  const creditMap = new Map<string, MoneyMinor>();
  const countMap = new Map<string, number>();

  for (const j of glJournals) {
    for (const line of j.lines) {
      debitMap.set(line.accountId, addMinor(debitMap.get(line.accountId) ?? 0, line.debitMinor));
      creditMap.set(line.accountId, addMinor(creditMap.get(line.accountId) ?? 0, line.creditMinor));
      countMap.set(line.accountId, (countMap.get(line.accountId) ?? 0) + 1);
    }
  }

  return accounts.map((acc) => {
    const postedDebitMinor = debitMap.get(acc.id) ?? 0;
    const postedCreditMinor = creditMap.get(acc.id) ?? 0;
    const netBalanceMinor = signedBalanceForAccount(acc, postedDebitMinor, postedCreditMinor);
    return {
      ...acc,
      postedDebitMinor,
      postedCreditMinor,
      netBalanceMinor,
      postedDebit: minorToDecimalString(postedDebitMinor),
      postedCredit: minorToDecimalString(postedCreditMinor),
      netBalance: minorToDecimalString(netBalanceMinor),
      journalLineCount: countMap.get(acc.id) ?? 0,
    };
  });
}

export function buildGeneralLedger(
  db: AccountingDbView,
  tenantId: string,
  params: { accountId?: string; dateFrom?: string; dateTo?: string; search?: string },
): GeneralLedgerResponse {
  const account = params.accountId
    ? resolveAccountById(db, tenantId, params.accountId)
    : undefined;

  const allGl = getEffectiveGlJournals(db, tenantId).sort((a, b) =>
    a.entryDate === b.entryDate ? a.createdAt.localeCompare(b.createdAt) : a.entryDate.localeCompare(b.entryDate),
  );

  let openingDebit = 0;
  let openingCredit = 0;
  if (account && params.dateFrom) {
    for (const j of allGl) {
      if (j.entryDate >= params.dateFrom) continue;
      for (const l of j.lines) {
        if (l.accountId === account.id) {
          openingDebit = addMinor(openingDebit, l.debitMinor);
          openingCredit = addMinor(openingCredit, l.creditMinor);
        }
      }
    }
  }

  const openingBalanceMinor = account
    ? signedBalanceForAccount(account, openingDebit, openingCredit)
    : 0;
  let running = openingBalanceMinor;
  const rows: GeneralLedgerRow[] = [];
  const q = params.search?.trim().toLowerCase() ?? '';

  for (const j of allGl) {
    if (params.dateFrom && j.entryDate < params.dateFrom) continue;
    if (params.dateTo && j.entryDate > params.dateTo) continue;

    for (const l of j.lines) {
      if (account && l.accountId !== account.id) continue;
      if (
        q &&
        !j.journalNumber.toLowerCase().includes(q) &&
        !j.memo.toLowerCase().includes(q) &&
        !l.accountCode.toLowerCase().includes(q) &&
        !l.accountName.toLowerCase().includes(q) &&
        !(l.description ?? '').toLowerCase().includes(q) &&
        !(l.partyName ?? '').toLowerCase().includes(q)
      ) {
        continue;
      }

      if (account) {
        running =
          account.normalBalance === 'debit'
            ? subMinor(addMinor(running, l.debitMinor), l.creditMinor)
            : subMinor(addMinor(running, l.creditMinor), l.debitMinor);
      }

      rows.push({
        id: l.id,
        journalId: j.id,
        journalNumber: j.journalNumber,
        entryDate: j.entryDate,
        periodName: j.periodName,
        sourceEventType: j.sourceEventType,
        sourceDocumentNumber: j.sourceDocumentNumber,
        accountId: l.accountId,
        accountCode: l.accountCode,
        accountName: l.accountName,
        partyName: l.partyName,
        description: l.description || j.memo,
        debitMinor: l.debitMinor,
        creditMinor: l.creditMinor,
        debitAmount: l.debitAmount,
        creditAmount: l.creditAmount,
        runningBalanceMinor: account ? running : subMinor(l.debitMinor, l.creditMinor),
        runningBalance: minorToDecimalString(account ? running : subMinor(l.debitMinor, l.creditMinor)),
      });
    }
  }

  return {
    accountId: account?.id,
    accountCode: account?.code,
    accountName: account?.name,
    normalBalance: account?.normalBalance,
    openingBalanceMinor,
    openingBalance: minorToDecimalString(openingBalanceMinor),
    closingBalanceMinor: account ? running : 0,
    closingBalance: minorToDecimalString(account ? running : 0),
    rows,
  };
}

export function buildTrialBalance(
  db: AccountingDbView,
  tenantId: string,
  params?: { asOfDate?: string; periodId?: string },
): TrialBalanceReport {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const asOfDate = params?.asOfDate || '2027-03-31';

  const accounts = db.ledgerAccounts
    .filter((a) => a.tenantId === tenantId)
    .sort((a, b) => a.code.localeCompare(b.code));

  const journals = getEffectiveGlJournals(db, tenantId, undefined, asOfDate).filter(
    (j) => !params?.periodId || j.periodId === params.periodId,
  );

  const debitByAcc = new Map<string, MoneyMinor>();
  const creditByAcc = new Map<string, MoneyMinor>();
  for (const j of journals) {
    for (const l of j.lines) {
      debitByAcc.set(l.accountId, addMinor(debitByAcc.get(l.accountId) ?? 0, l.debitMinor));
      creditByAcc.set(l.accountId, addMinor(creditByAcc.get(l.accountId) ?? 0, l.creditMinor));
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;

  for (const acc of accounts) {
    const rawDr = debitByAcc.get(acc.id) ?? 0;
    const rawCr = creditByAcc.get(acc.id) ?? 0;
    if (rawDr === 0 && rawCr === 0) continue;

    // Net balance column presentation
    const netDrCr = subMinor(rawDr, rawCr);
    const debitMinor = netDrCr > 0 ? netDrCr : 0;
    const creditMinor = netDrCr < 0 ? Math.abs(netDrCr) : 0;
    const netBalanceMinor = signedBalanceForAccount(acc, rawDr, rawCr);

    totalDebitMinor = addMinor(totalDebitMinor, debitMinor);
    totalCreditMinor = addMinor(totalCreditMinor, creditMinor);

    rows.push({
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.accountType,
      normalBalance: acc.normalBalance,
      debitMinor,
      creditMinor,
      debitAmount: minorToDecimalString(debitMinor),
      creditAmount: minorToDecimalString(creditMinor),
      netBalanceMinor,
      netBalance: minorToDecimalString(netBalanceMinor),
    });
  }

  return {
    asOfDate,
    periodId: params?.periodId,
    currency,
    rows,
    totalDebitMinor,
    totalCreditMinor,
    totalDebit: minorToDecimalString(totalDebitMinor),
    totalCredit: minorToDecimalString(totalCreditMinor),
    isBalanced: totalDebitMinor === totalCreditMinor,
  };
}

export function buildFinancialStatements(
  db: AccountingDbView,
  tenantId: string,
  dateFrom = '2026-04-01',
  dateTo = '2026-12-31',
): FinancialStatementsReport {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const accounts = db.ledgerAccounts
    .filter((a) => a.tenantId === tenantId)
    .sort((a, b) => a.code.localeCompare(b.code));

  const pnlJournals = getEffectiveGlJournals(db, tenantId, dateFrom, dateTo);
  const bsJournals = getEffectiveGlJournals(db, tenantId, undefined, dateTo);

  const sumPeriodAccount = (journals: JournalEntry[]) => {
    const map = new Map<string, MoneyMinor>();
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    for (const j of journals) {
      for (const l of j.lines) {
        const acc = accMap.get(l.accountId);
        if (!acc) continue;
        const delta =
          acc.normalBalance === 'debit'
            ? subMinor(l.debitMinor, l.creditMinor)
            : subMinor(l.creditMinor, l.debitMinor);
        map.set(acc.id, addMinor(map.get(acc.id) ?? 0, delta));
      }
    }
    return map;
  };

  const pnlMap = sumPeriodAccount(pnlJournals);
  const bsMap = sumPeriodAccount(bsJournals);

  const revenueLines: StatementSectionLine[] = [];
  const cogsLines: StatementSectionLine[] = [];
  const operatingExpenseLines: StatementSectionLine[] = [];

  for (const acc of accounts) {
    const amt = pnlMap.get(acc.id) ?? 0;
    if (amt === 0) continue;
    if (acc.accountType === 'revenue') {
      // Contra-revenue accounts (sales_returns_contra, normalBalance: 'debit') reduce net revenue
      const signed = acc.normalBalance === 'debit' ? -amt : amt;
      revenueLines.push({
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        subType: acc.subType,
        amountMinor: signed,
        amount: minorToDecimalString(signed),
      });
    } else if (acc.accountType === 'expense') {
      const target =
        acc.subType === 'cogs' || acc.subType === 'inventory_adjustment'
          ? cogsLines
          : operatingExpenseLines;
      target.push({
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        subType: acc.subType,
        amountMinor: amt,
        amount: minorToDecimalString(amt),
      });
    }
  }

  const totalRevenueMinor = revenueLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const totalCogsMinor = cogsLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const grossProfitMinor = subMinor(totalRevenueMinor, totalCogsMinor);
  const totalOperatingExpenseMinor = operatingExpenseLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const netProfitMinor = subMinor(grossProfitMinor, totalOperatingExpenseMinor);

  const assetLines: StatementSectionLine[] = [];
  const liabilityLines: StatementSectionLine[] = [];
  const equityLines: StatementSectionLine[] = [];

  // Cumulative net earnings up through dateTo belong on the Balance Sheet Equity section
  let cumulativeRevenue = 0;
  let cumulativeExpense = 0;

  for (const acc of accounts) {
    const amt = bsMap.get(acc.id) ?? 0;
    if (acc.accountType === 'revenue') {
      cumulativeRevenue = addMinor(cumulativeRevenue, acc.normalBalance === 'debit' ? -amt : amt);
      continue;
    }
    if (acc.accountType === 'expense') {
      cumulativeExpense = addMinor(cumulativeExpense, amt);
      continue;
    }
    if (amt === 0) continue;
    const line: StatementSectionLine = {
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      subType: acc.subType,
      amountMinor: amt,
      amount: minorToDecimalString(amt),
    };
    if (acc.accountType === 'asset') assetLines.push(line);
    else if (acc.accountType === 'liability') liabilityLines.push(line);
    else equityLines.push(line);
  }

  const totalAssetsMinor = assetLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const totalLiabilitiesMinor = liabilityLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const currentEarningsMinor = subMinor(cumulativeRevenue, cumulativeExpense);
  const equityAccountsMinor = equityLines.reduce((acc, l) => addMinor(acc, l.amountMinor), 0);
  const totalEquityMinor = addMinor(equityAccountsMinor, currentEarningsMinor);
  const totalLiabilitiesAndEquityMinor = addMinor(totalLiabilitiesMinor, totalEquityMinor);
  const varianceMinor = subMinor(totalAssetsMinor, totalLiabilitiesAndEquityMinor);

  return {
    dateFrom,
    dateTo,
    currency,
    profitAndLoss: {
      revenueLines,
      totalRevenueMinor,
      totalRevenue: minorToDecimalString(totalRevenueMinor),
      cogsLines,
      totalCogsMinor,
      totalCogs: minorToDecimalString(totalCogsMinor),
      grossProfitMinor,
      grossProfit: minorToDecimalString(grossProfitMinor),
      operatingExpenseLines,
      totalOperatingExpenseMinor,
      totalOperatingExpense: minorToDecimalString(totalOperatingExpenseMinor),
      netProfitMinor,
      netProfit: minorToDecimalString(netProfitMinor),
    },
    balanceSheet: {
      asOfDate: dateTo,
      assetLines,
      totalAssetsMinor,
      totalAssets: minorToDecimalString(totalAssetsMinor),
      liabilityLines,
      totalLiabilitiesMinor,
      totalLiabilities: minorToDecimalString(totalLiabilitiesMinor),
      equityLines,
      currentEarningsMinor,
      currentEarnings: minorToDecimalString(currentEarningsMinor),
      totalEquityMinor,
      totalEquity: minorToDecimalString(totalEquityMinor),
      totalLiabilitiesAndEquityMinor,
      totalLiabilitiesAndEquity: minorToDecimalString(totalLiabilitiesAndEquityMinor),
      varianceMinor,
      isBalanced: varianceMinor === 0,
    },
    cashFlowStatement: buildCashFlowStatement(db, tenantId, dateFrom, dateTo),
  };
}

/**
 * Indirect Method Statement of Cash Flows derived strictly from posted GL journal lines.
 * Because every posted journal balances (Dr == Cr), partitioning non-cash accounts into
 * Operating Income (Net Profit), Working Capital Changes, Investing, and Financing guarantees
 * Opening Cash + Net Cash Change reconciles to Closing Cash & Bank GL balances cleanly.
 */
export function buildCashFlowStatement(
  db: AccountingDbView,
  tenantId: string,
  dateFrom = '2026-04-01',
  dateTo = '2026-12-31',
): CashFlowStatementReport {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const accounts = db.ledgerAccounts
    .filter((a) => a.tenantId === tenantId)
    .sort((a, b) => a.code.localeCompare(b.code));
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  const journals = db.journalEntries.filter(
    (j) => j.tenantId === tenantId && (j.status === 'posted' || j.status === 'reversed'),
  );

  let openingCashMinor = 0;
  let glClosingCashMinor = 0;
  let netProfitMinor = 0;
  const periodCashEffectByAccount = new Map<string, MoneyMinor>();

  for (const j of journals) {
    for (const line of j.lines) {
      const acc = accMap.get(line.accountId);
      if (!acc) continue;

      if (acc.subType === 'cash_and_bank') {
        const cashDelta = subMinor(line.debitMinor, line.creditMinor);
        if (j.entryDate < dateFrom) {
          openingCashMinor = addMinor(openingCashMinor, cashDelta);
        }
        if (j.entryDate <= dateTo) {
          glClosingCashMinor = addMinor(glClosingCashMinor, cashDelta);
        }
        continue;
      }

      if (j.entryDate < dateFrom || j.entryDate > dateTo) continue;

      // For any non-cash account, Credit > Debit represents a source of funds (+),
      // while Debit > Credit represents a use of funds (-).
      const cashSourceMinor = subMinor(line.creditMinor, line.debitMinor);
      if (acc.accountType === 'revenue' || acc.accountType === 'expense') {
        netProfitMinor = addMinor(netProfitMinor, cashSourceMinor);
      } else {
        periodCashEffectByAccount.set(
          acc.id,
          addMinor(periodCashEffectByAccount.get(acc.id) ?? 0, cashSourceMinor),
        );
      }
    }
  }

  const workingCapitalAdjustments: CashFlowLineItem[] = [];
  const investingActivities: CashFlowLineItem[] = [];
  const financingActivities: CashFlowLineItem[] = [];

  for (const acc of accounts) {
    const effectMinor = periodCashEffectByAccount.get(acc.id) ?? 0;
    if (effectMinor === 0) continue;

    const item: CashFlowLineItem = {
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      subType: acc.subType,
      cashEffectMinor: effectMinor,
      cashEffect: minorToDecimalString(effectMinor),
    };

    if (acc.subType === 'fixed_asset') {
      investingActivities.push(item);
    } else if (acc.accountType === 'equity') {
      financingActivities.push(item);
    } else {
      // Operational current assets (AR, Inventory, Input Tax, Prepaid) and current liabilities (AP, GRN Clearing, Output GST)
      workingCapitalAdjustments.push(item);
    }
  }

  const operatingWorkingCapitalTotalMinor = workingCapitalAdjustments.reduce(
    (acc, item) => addMinor(acc, item.cashEffectMinor),
    0,
  );
  const netCashFromOperatingMinor = addMinor(netProfitMinor, operatingWorkingCapitalTotalMinor);
  const netCashFromInvestingMinor = investingActivities.reduce(
    (acc, item) => addMinor(acc, item.cashEffectMinor),
    0,
  );
  const netCashFromFinancingMinor = financingActivities.reduce(
    (acc, item) => addMinor(acc, item.cashEffectMinor),
    0,
  );

  const netCashChangeMinor = addMinor(
    netCashFromOperatingMinor,
    netCashFromInvestingMinor,
    netCashFromFinancingMinor,
  );
  const closingCashMinor = addMinor(openingCashMinor, netCashChangeMinor);
  const varianceMinor = subMinor(glClosingCashMinor, closingCashMinor);

  return {
    dateFrom,
    dateTo,
    currency,
    netProfitMinor,
    netProfit: minorToDecimalString(netProfitMinor),
    workingCapitalAdjustments,
    operatingWorkingCapitalTotalMinor,
    operatingWorkingCapitalTotal: minorToDecimalString(operatingWorkingCapitalTotalMinor),
    netCashFromOperatingMinor,
    netCashFromOperating: minorToDecimalString(netCashFromOperatingMinor),
    investingActivities,
    netCashFromInvestingMinor,
    netCashFromInvesting: minorToDecimalString(netCashFromInvestingMinor),
    financingActivities,
    netCashFromFinancingMinor,
    netCashFromFinancing: minorToDecimalString(netCashFromFinancingMinor),
    openingCashMinor,
    openingCash: minorToDecimalString(openingCashMinor),
    netCashChangeMinor,
    netCashChange: minorToDecimalString(netCashChangeMinor),
    closingCashMinor,
    closingCash: minorToDecimalString(closingCashMinor),
    glClosingCashMinor,
    glClosingCash: minorToDecimalString(glClosingCashMinor),
    varianceMinor,
    reconcilesToCashAccounts: varianceMinor === 0,
  };
}

function diffDays(laterDate: string, earlierDate: string): number {
  const a = Date.parse(`${laterDate}T00:00:00Z`);
  const b = Date.parse(`${earlierDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor((a - b) / (1000 * 60 * 60 * 24)));
}

export function buildSubledgerReport(
  db: AccountingDbView,
  tenantId: string,
  type: 'receivable' | 'payable',
  asOfDate = '2026-12-22',
): SubledgerSummaryReport {
  syncPartySubledgerBalances(db, tenantId);
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const accountBalances = buildLedgerAccountsWithBalances(db, tenantId);

  if (type === 'receivable') {
    const arAcc = resolveSystemAccount(db, tenantId, 'accounts_receivable');
    const arBal = accountBalances.find((a) => a.id === arAcc.id)?.netBalanceMinor ?? 0;

    const invoices = db.salesInvoices.filter(
      (i) => i.tenantId === tenantId && !['draft', 'cancelled'].includes(i.status),
    );
    const payments = db.payments.filter(
      (p) => p.tenantId === tenantId && p.direction === 'inbound_customer',
    );
    const creditNotes = db.creditNotes.filter((cn) => cn.tenantId === tenantId);

    const openDocuments: SubledgerOpenDocument[] = [];
    const parties: SubledgerPartyRow[] = db.customers
      .filter((c) => c.tenantId === tenantId)
      .map((c) => {
        const custInvs = invoices.filter((i) => i.customerId === c.id);
        const custPays = payments.filter((p) => p.partyId === c.id);
        const custNotes = creditNotes.filter((cn) => cn.customerId === c.id);

        const openingMinor = toMinorUnits(c.financial.openingBalance);
        const billedMinor = custInvs.reduce((acc, i) => addMinor(acc, toMinorUnits(i.grandTotal)), 0);
        const paidMinor = custPays.reduce((acc, p) => addMinor(acc, toMinorUnits(p.amount)), 0);
        const notesMinor = custNotes.reduce((acc, cn) => addMinor(acc, toMinorUnits(cn.grandTotal)), 0);
        const closingMinor = toMinorUnits(c.financial.outstandingBalance);

        const unappliedCnMinor = custNotes.reduce(
          (acc, cn) => addMinor(acc, toMinorUnits(cn.unappliedAmount ?? (!cn.invoiceId ? cn.grandTotal : 0))),
          0,
        );
        const aging = {
          current: subMinor(openingMinor, unappliedCnMinor),
          days1To30: 0,
          days31To60: 0,
          days61To90: 0,
          days90Plus: 0,
        };
        for (const inv of custInvs) {
          const outMinor = toMinorUnits(inv.outstandingAmount);
          if (outMinor <= 0) continue;
          const overdue = diffDays(asOfDate, inv.dueDate);
          if (overdue === 0) aging.current = addMinor(aging.current, outMinor);
          else if (overdue <= 30) aging.days1To30 = addMinor(aging.days1To30, outMinor);
          else if (overdue <= 60) aging.days31To60 = addMinor(aging.days31To60, outMinor);
          else if (overdue <= 90) aging.days61To90 = addMinor(aging.days61To90, outMinor);
          else aging.days90Plus = addMinor(aging.days90Plus, outMinor);

          openDocuments.push({
            documentId: inv.id,
            documentNumber: inv.invoiceNumber,
            documentDate: inv.invoiceDate,
            dueDate: inv.dueDate,
            daysOverdue: overdue,
            partyId: c.id,
            partyName: c.name,
            grandTotal: minorToDecimalString(toMinorUnits(inv.grandTotal)),
            paidAmount: minorToDecimalString(toMinorUnits(inv.paidAmount)),
            notesAmount: minorToDecimalString(toMinorUnits(inv.creditedAmount)),
            outstandingAmount: minorToDecimalString(outMinor),
            status: inv.status,
          });
        }

        return {
          partyId: c.id,
          partyCode: c.code,
          partyName: c.name,
          taxRegistrationType: c.tax.taxRegistrationType,
          gstin: c.tax.gstin,
          creditLimitMinor: toMinorUnits(c.financial.creditLimit),
          openingBalanceMinor: openingMinor,
          billedMinor,
          paidMinor,
          notesMinor,
          closingBalanceMinor: closingMinor,
          openingBalance: minorToDecimalString(openingMinor),
          billedTotal: minorToDecimalString(billedMinor),
          paidTotal: minorToDecimalString(paidMinor),
          notesTotal: minorToDecimalString(notesMinor),
          closingBalance: minorToDecimalString(closingMinor),
          aging: {
            current: minorToDecimalString(aging.current),
            days1To30: minorToDecimalString(aging.days1To30),
            days31To60: minorToDecimalString(aging.days31To60),
            days61To90: minorToDecimalString(aging.days61To90),
            days90Plus: minorToDecimalString(aging.days90Plus),
          },
        };
      });

    const subledgerTotalMinor = parties.reduce((acc, p) => addMinor(acc, p.closingBalanceMinor), 0);
    const varianceMinor = subMinor(arBal, subledgerTotalMinor);

    return {
      type: 'receivable',
      asOfDate,
      currency,
      controlAccountCode: arAcc.code,
      controlAccountName: arAcc.name,
      controlAccountBalanceMinor: arBal,
      controlAccountBalance: minorToDecimalString(arBal),
      subledgerTotalMinor,
      subledgerTotal: minorToDecimalString(subledgerTotalMinor),
      varianceMinor,
      reconciled: varianceMinor === 0,
      parties,
      openDocuments,
    };
  }

  // Payables (AP)
  const apAcc = resolveSystemAccount(db, tenantId, 'accounts_payable');
  const apBal = accountBalances.find((a) => a.id === apAcc.id)?.netBalanceMinor ?? 0;

  const bills = db.purchaseBills.filter(
    (b) => b.tenantId === tenantId && !['draft', 'cancelled'].includes(b.status),
  );
  const payments = db.payments.filter(
    (p) => p.tenantId === tenantId && p.direction === 'outbound_supplier',
  );
  const debitNotes = db.debitNotes.filter((dn) => dn.tenantId === tenantId);
  const apExpenses = db.expenseVouchers.filter(
    (e) =>
      e.tenantId === tenantId &&
      e.status === 'posted' &&
      e.settlementMode === 'accounts_payable' &&
      Boolean(e.supplierId),
  );

  const openDocuments: SubledgerOpenDocument[] = [];
  const parties: SubledgerPartyRow[] = db.suppliers
    .filter((s) => s.tenantId === tenantId)
    .map((s) => {
      const supBills = bills.filter((b) => b.supplierId === s.id);
      const supExps = apExpenses.filter((e) => e.supplierId === s.id);
      const supPays = payments.filter((p) => p.partyId === s.id);
      const supNotes = debitNotes.filter((dn) => dn.supplierId === s.id);

      const openingMinor = toMinorUnits(s.financial.openingBalance);
      const billedMinor = addMinor(
        supBills.reduce((acc, b) => addMinor(acc, toMinorUnits(b.grandTotal)), 0),
        supExps.reduce((acc, e) => addMinor(acc, e.totalMinor), 0),
      );
      const paidMinor = supPays.reduce((acc, p) => addMinor(acc, toMinorUnits(p.amount)), 0);
      const notesMinor = supNotes.reduce((acc, dn) => addMinor(acc, toMinorUnits(dn.grandTotal)), 0);
      const closingMinor = toMinorUnits(s.financial.outstandingBalance);

      const unappliedDnMinor = supNotes.reduce(
        (acc, dn) => addMinor(acc, toMinorUnits(dn.unappliedAmount ?? (!dn.purchaseBillId ? dn.grandTotal : 0))),
        0,
      );
      const aging = {
        current: subMinor(openingMinor, unappliedDnMinor),
        days1To30: 0,
        days31To60: 0,
        days61To90: 0,
        days90Plus: 0,
      };
      for (const exp of supExps) {
        aging.current = addMinor(aging.current, exp.totalMinor);
        openDocuments.push({
          documentId: exp.id,
          documentNumber: exp.voucherNumber,
          documentDate: exp.expenseDate,
          dueDate: exp.expenseDate,
          daysOverdue: 0,
          partyId: s.id,
          partyName: s.name,
          grandTotal: exp.totalAmount,
          paidAmount: '0.00',
          notesAmount: '0.00',
          outstandingAmount: exp.totalAmount,
          status: exp.status,
        });
      }
      for (const bill of supBills) {
        const outMinor = toMinorUnits(bill.outstandingAmount);
        if (outMinor <= 0) continue;
        const overdue = diffDays(asOfDate, bill.dueDate);
        if (overdue === 0) aging.current = addMinor(aging.current, outMinor);
        else if (overdue <= 30) aging.days1To30 = addMinor(aging.days1To30, outMinor);
        else if (overdue <= 60) aging.days31To60 = addMinor(aging.days31To60, outMinor);
        else if (overdue <= 90) aging.days61To90 = addMinor(aging.days61To90, outMinor);
        else aging.days90Plus = addMinor(aging.days90Plus, outMinor);

        openDocuments.push({
          documentId: bill.id,
          documentNumber: bill.billNumber,
          documentDate: bill.supplierInvoiceDate,
          dueDate: bill.dueDate,
          daysOverdue: overdue,
          partyId: s.id,
          partyName: s.name,
          grandTotal: minorToDecimalString(toMinorUnits(bill.grandTotal)),
          paidAmount: minorToDecimalString(toMinorUnits(bill.paidAmount)),
          notesAmount: minorToDecimalString(toMinorUnits(bill.debitedAmount)),
          outstandingAmount: minorToDecimalString(outMinor),
          status: bill.status,
        });
      }

      return {
        partyId: s.id,
        partyCode: s.code,
        partyName: s.name,
        taxRegistrationType: s.tax.taxRegistrationType,
        gstin: s.tax.gstin,
        creditLimitMinor: toMinorUnits(s.financial.creditLimit),
        openingBalanceMinor: openingMinor,
        billedMinor,
        paidMinor,
        notesMinor,
        closingBalanceMinor: closingMinor,
        openingBalance: minorToDecimalString(openingMinor),
        billedTotal: minorToDecimalString(billedMinor),
        paidTotal: minorToDecimalString(paidMinor),
        notesTotal: minorToDecimalString(notesMinor),
        closingBalance: minorToDecimalString(closingMinor),
        aging: {
          current: minorToDecimalString(aging.current),
          days1To30: minorToDecimalString(aging.days1To30),
          days31To60: minorToDecimalString(aging.days31To60),
          days61To90: minorToDecimalString(aging.days61To90),
          days90Plus: minorToDecimalString(aging.days90Plus),
        },
      };
    });

  const subledgerTotalMinor = parties.reduce((acc, p) => addMinor(acc, p.closingBalanceMinor), 0);
  const varianceMinor = subMinor(apBal, subledgerTotalMinor);

  return {
    type: 'payable',
    asOfDate,
    currency,
    controlAccountCode: apAcc.code,
    controlAccountName: apAcc.name,
    controlAccountBalanceMinor: apBal,
    controlAccountBalance: minorToDecimalString(apBal),
    subledgerTotalMinor,
    subledgerTotal: minorToDecimalString(subledgerTotalMinor),
    varianceMinor,
    reconciled: varianceMinor === 0,
    parties,
    openDocuments,
  };
}

export function buildCashBankAccountsView(
  db: AccountingDbView,
  tenantId: string,
): CashBankAccount[] {
  const balances = buildLedgerAccountsWithBalances(db, tenantId);
  return db.cashBankAccounts
    .filter((b) => b.tenantId === tenantId)
    .map((b) => {
      const gl = balances.find((a) => a.id === b.glAccountId);
      const bookBalanceMinor = gl?.netBalanceMinor ?? 0;
      const unreconciled = db.bankStatementLines.filter(
        (sl) => sl.tenantId === tenantId && sl.bankAccountId === b.id && sl.status === 'unmatched',
      ).length;
      return {
        ...b,
        glAccountCode: gl?.code ?? b.glAccountCode,
        glAccountName: gl?.name ?? b.glAccountName,
        bookBalanceMinor,
        bookBalance: minorToDecimalString(bookBalanceMinor),
        unreconciledStatementCount: unreconciled,
      };
    });
}

export function buildGstTaxReport(
  db: AccountingDbView,
  tenantId: string,
  dateFrom = '2026-04-01',
  dateTo = '2026-12-31',
): GstTaxReport {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const taxType = tenant?.registration.taxRegistrationType ?? 'Regular GST';
  const regularGst = taxType === 'Regular GST';
  const gstSupported = taxType !== 'VAT / International' && taxType !== 'Unregistered';
  const regimeNote =
    taxType === 'Regular GST'
      ? 'Regular GST: eligible input GST posts to recoverable ITC (1410/1420/1430) and offsets Output GST (2210/2220/2230).'
      : taxType === 'Composition Scheme'
        ? 'Composition Scheme: vendor purchase tax is non-creditable (absorbed into purchase/expense cost); zero ITC is claimed.'
        : taxType === 'Unregistered'
          ? 'Unregistered business: GST output tax is not collected on sales and zero purchase ITC is claimed.'
          : 'VAT / International: Indian GST filing is deferred/unsupported under this registration type.';

  if (taxType === 'VAT / International') {
    return {
      tenantTaxType: taxType,
      tenantGstin: tenant?.registration.gstin,
      gstSupported: false,
      regimeNote,
      dateFrom,
      dateTo,
      currency,
      outputCgst: '0.00',
      outputSgst: '0.00',
      outputIgst: '0.00',
      outputGrossTotal: '0.00',
      outputCreditNoteAdjustment: '0.00',
      netOutputTax: '0.00',
      inputCgst: '0.00',
      inputSgst: '0.00',
      inputIgst: '0.00',
      inputGrossItc: '0.00',
      inputDebitNoteAdjustment: '0.00',
      netEligibleItc: '0.00',
      blockedItcTax: '0.00',
      netGstPayable: '0.00',
      glOutputTaxBalance: '0.00',
      glInputItcBalance: '0.00',
      transactions: [],
    };
  }

  const transactions: GstTaxTransactionRow[] = [];
  const journalMap = new Map(
    db.journalEntries
      .filter((j) => j.tenantId === tenantId && j.sourceEventId)
      .map((j) => [`${j.sourceEventType}:${j.sourceEventId}`, j.journalNumber]),
  );

  let outCgst = 0;
  let outSgst = 0;
  let outIgst = 0;
  let cnAdj = 0;
  let inCgst = 0;
  let inSgst = 0;
  let inIgst = 0;
  let dnAdj = 0;
  let blockedItc = 0;

  for (const inv of db.salesInvoices) {
    if (inv.tenantId !== tenantId || ['draft', 'cancelled'].includes(inv.status)) continue;
    if (inv.invoiceDate < dateFrom || inv.invoiceDate > dateTo) continue;
    const c = toMinorUnits(inv.cgstTotal);
    const s = toMinorUnits(inv.sgstTotal);
    const ig = toMinorUnits(inv.igstTotal);
    outCgst = addMinor(outCgst, c);
    outSgst = addMinor(outSgst, s);
    outIgst = addMinor(outIgst, ig);
    transactions.push({
      id: inv.id,
      date: inv.invoiceDate,
      documentType: 'Sales Invoice',
      documentNumber: inv.invoiceNumber,
      partyName: inv.customerName,
      partyGstin: inv.customerGstin,
      supplyType: inv.supplyType,
      taxableAmount: minorToDecimalString(toMinorUnits(inv.taxableValue)),
      cgstAmount: minorToDecimalString(c),
      sgstAmount: minorToDecimalString(s),
      igstAmount: minorToDecimalString(ig),
      taxEffect: 'output_liability',
      journalNumber: journalMap.get(`sales_invoice:${inv.id}`),
    });
  }

  for (const cn of db.creditNotes) {
    if (cn.tenantId !== tenantId || cn.status === 'draft') continue;
    if (cn.issueDate < dateFrom || cn.issueDate > dateTo) continue;
    const c = toMinorUnits(cn.cgstTotal);
    const s = toMinorUnits(cn.sgstTotal);
    const ig = toMinorUnits(cn.igstTotal);
    cnAdj = addMinor(cnAdj, c, s, ig);
    outCgst = subMinor(outCgst, c);
    outSgst = subMinor(outSgst, s);
    outIgst = subMinor(outIgst, ig);
    transactions.push({
      id: cn.id,
      date: cn.issueDate,
      documentType: 'Credit Note',
      documentNumber: cn.creditNoteNumber,
      partyName: cn.customerName,
      supplyType: ig > 0 ? 'inter_state' : 'intra_state',
      taxableAmount: minorToDecimalString(toMinorUnits(cn.taxableValue)),
      cgstAmount: minorToDecimalString(c),
      sgstAmount: minorToDecimalString(s),
      igstAmount: minorToDecimalString(ig),
      taxEffect: 'output_reduction',
      journalNumber: journalMap.get(`credit_note:${cn.id}`),
    });
  }

  for (const bill of db.purchaseBills) {
    if (bill.tenantId !== tenantId || ['draft', 'cancelled'].includes(bill.status)) continue;
    if (bill.supplierInvoiceDate < dateFrom || bill.supplierInvoiceDate > dateTo) continue;
    const c = toMinorUnits(bill.cgstTotal);
    const s = toMinorUnits(bill.sgstTotal);
    const ig = toMinorUnits(bill.igstTotal);
    if (regularGst) {
      inCgst = addMinor(inCgst, c);
      inSgst = addMinor(inSgst, s);
      inIgst = addMinor(inIgst, ig);
    } else {
      blockedItc = addMinor(blockedItc, c, s, ig);
    }
    transactions.push({
      id: bill.id,
      date: bill.supplierInvoiceDate,
      documentType: 'Purchase Bill',
      documentNumber: bill.billNumber,
      partyName: bill.supplierName,
      partyGstin: bill.supplierGstin,
      supplyType: bill.supplyType,
      taxableAmount: minorToDecimalString(toMinorUnits(bill.taxableValue)),
      cgstAmount: minorToDecimalString(c),
      sgstAmount: minorToDecimalString(s),
      igstAmount: minorToDecimalString(ig),
      taxEffect: regularGst ? 'input_itc' : 'blocked_itc',
      journalNumber: journalMap.get(`purchase_bill:${bill.id}`),
    });
  }

  for (const dn of db.debitNotes) {
    if (dn.tenantId !== tenantId || dn.status === 'draft') continue;
    if (dn.issueDate < dateFrom || dn.issueDate > dateTo) continue;
    const c = toMinorUnits(dn.cgstTotal);
    const s = toMinorUnits(dn.sgstTotal);
    const ig = toMinorUnits(dn.igstTotal);
    if (regularGst) {
      dnAdj = addMinor(dnAdj, c, s, ig);
      inCgst = subMinor(inCgst, c);
      inSgst = subMinor(inSgst, s);
      inIgst = subMinor(inIgst, ig);
    }
    transactions.push({
      id: dn.id,
      date: dn.issueDate,
      documentType: 'Debit Note',
      documentNumber: dn.debitNoteNumber,
      partyName: dn.supplierName,
      supplyType: ig > 0 ? 'inter_state' : 'intra_state',
      taxableAmount: minorToDecimalString(toMinorUnits(dn.taxableValue)),
      cgstAmount: minorToDecimalString(c),
      sgstAmount: minorToDecimalString(s),
      igstAmount: minorToDecimalString(ig),
      taxEffect: regularGst ? 'input_reduction' : 'blocked_itc',
      journalNumber: journalMap.get(`debit_note:${dn.id}`),
    });
  }

  for (const exp of db.expenseVouchers) {
    if (exp.tenantId !== tenantId || exp.status !== 'posted') continue;
    if (exp.expenseDate < dateFrom || exp.expenseDate > dateTo) continue;
    const expTax = addMinor(exp.cgstMinor, exp.sgstMinor, exp.igstMinor);
    if (expTax === 0) continue;
    const eligible = regularGst && exp.taxEligibleForItc;
    if (eligible) {
      inCgst = addMinor(inCgst, exp.cgstMinor);
      inSgst = addMinor(inSgst, exp.sgstMinor);
      inIgst = addMinor(inIgst, exp.igstMinor);
    } else {
      blockedItc = addMinor(blockedItc, expTax);
    }
    transactions.push({
      id: exp.id,
      date: exp.expenseDate,
      documentType: 'Expense Voucher',
      documentNumber: exp.voucherNumber,
      partyName: exp.vendorName,
      partyGstin: exp.vendorGstin,
      supplyType: exp.supplyType,
      taxableAmount: exp.taxableAmount,
      cgstAmount: exp.cgstAmount,
      sgstAmount: exp.sgstAmount,
      igstAmount: exp.igstAmount,
      taxEffect: eligible ? 'input_itc' : 'blocked_itc',
      journalNumber: exp.postedJournalNumber,
    });
  }

  transactions.sort((a, b) => b.date.localeCompare(a.date));

  const outputGrossTotal = addMinor(outCgst, outSgst, outIgst, cnAdj);
  const netOutputTax = addMinor(outCgst, outSgst, outIgst);
  const inputGrossItc = addMinor(inCgst, inSgst, inIgst, dnAdj);
  const netEligibleItc = addMinor(inCgst, inSgst, inIgst);
  const netGstPayable = subMinor(netOutputTax, netEligibleItc);

  const balances = buildLedgerAccountsWithBalances(db, tenantId);
  const glOutTax = balances
    .filter((a) => a.subType === 'output_tax_payable')
    .reduce((acc, a) => addMinor(acc, a.netBalanceMinor), 0);
  const glInTax = balances
    .filter((a) => a.subType === 'input_tax_credit')
    .reduce((acc, a) => addMinor(acc, a.netBalanceMinor), 0);

  return {
    tenantTaxType: taxType,
    tenantGstin: tenant?.registration.gstin,
    gstSupported,
    regimeNote,
    dateFrom,
    dateTo,
    currency,
    outputCgst: minorToDecimalString(outCgst),
    outputSgst: minorToDecimalString(outSgst),
    outputIgst: minorToDecimalString(outIgst),
    outputGrossTotal: minorToDecimalString(outputGrossTotal),
    outputCreditNoteAdjustment: minorToDecimalString(cnAdj),
    netOutputTax: minorToDecimalString(netOutputTax),
    inputCgst: minorToDecimalString(inCgst),
    inputSgst: minorToDecimalString(inSgst),
    inputIgst: minorToDecimalString(inIgst),
    inputGrossItc: minorToDecimalString(inputGrossItc),
    inputDebitNoteAdjustment: minorToDecimalString(dnAdj),
    netEligibleItc: minorToDecimalString(netEligibleItc),
    blockedItcTax: minorToDecimalString(blockedItc),
    netGstPayable: minorToDecimalString(netGstPayable),
    glOutputTaxBalance: minorToDecimalString(glOutTax),
    glInputItcBalance: minorToDecimalString(glInTax),
    transactions,
  };
}

export function buildFinanceDashboardMetrics(
  db: AccountingDbView,
  tenantId: string,
): FinanceDashboardMetrics {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const currency = tenant?.preferences.currency ?? 'INR';
  const accountBalances = buildLedgerAccountsWithBalances(db, tenantId);

  const cashMinor = accountBalances
    .filter((a) => a.subType === 'cash_and_bank')
    .reduce((acc, a) => addMinor(acc, a.netBalanceMinor), 0);
  const arAcc = resolveSystemAccount(db, tenantId, 'accounts_receivable');
  const apAcc = resolveSystemAccount(db, tenantId, 'accounts_payable');
  const invAcc = resolveSystemAccount(db, tenantId, 'inventory_asset');

  const arMinor = accountBalances.find((a) => a.id === arAcc.id)?.netBalanceMinor ?? 0;
  const apMinor = accountBalances.find((a) => a.id === apAcc.id)?.netBalanceMinor ?? 0;
  const invMinor = accountBalances.find((a) => a.id === invAcc.id)?.netBalanceMinor ?? 0;

  const currentPeriod =
    db.fiscalPeriods.find((p) => p.tenantId === tenantId && p.status === 'open') ??
    db.fiscalPeriods.find((p) => p.tenantId === tenantId);

  const statements = buildFinancialStatements(
    db,
    tenantId,
    currentPeriod?.startDate ?? '2026-12-01',
    currentPeriod?.endDate ?? '2026-12-31',
  );
  const tb = buildTrialBalance(db, tenantId, { asOfDate: '2027-03-31' });
  const gst = buildGstTaxReport(db, tenantId);

  const tenantJournals = db.journalEntries
    .filter((j) => j.tenantId === tenantId)
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt));

  return {
    currency,
    currentPeriodName: currentPeriod?.name ?? 'Current Period',
    currentPeriodStatus: (currentPeriod?.status ?? 'open') as FiscalPeriodStatus,
    cashAndBankBalance: minorToDecimalString(cashMinor),
    accountsReceivable: minorToDecimalString(arMinor),
    accountsPayable: minorToDecimalString(apMinor),
    inventoryValuation: minorToDecimalString(invMinor),
    periodRevenue: statements.profitAndLoss.totalRevenue,
    periodExpensesAndCogs: minorToDecimalString(
      addMinor(statements.profitAndLoss.totalCogsMinor, statements.profitAndLoss.totalOperatingExpenseMinor),
    ),
    periodNetProfit: statements.profitAndLoss.netProfit,
    netGstPayable: gst.netGstPayable,
    postedJournalsCount: tenantJournals.filter((j) => j.status === 'posted' || j.status === 'reversed').length,
    draftJournalsCount: tenantJournals.filter((j) => j.status === 'draft').length,
    unreconciledBankLinesCount: db.bankStatementLines.filter(
      (l) => l.tenantId === tenantId && l.status === 'unmatched',
    ).length,
    trialBalanceBalanced: tb.isBalanced,
    recentJournals: tenantJournals.slice(0, 6),
  };
}

export { allocateProportionally, fromMinorUnits, minorToDecimalString, roundMoney, toMinorUnits };
