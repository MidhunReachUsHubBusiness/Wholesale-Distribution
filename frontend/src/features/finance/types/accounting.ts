import type { TaxSupplyType } from '@/utils/gst';
import type { DecimalString, MoneyMinor } from '@/utils/money';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';

export type AccountSubType =
  | 'cash_and_bank'
  | 'accounts_receivable'
  | 'inventory_asset'
  | 'input_tax_credit'
  | 'other_current_asset'
  | 'fixed_asset'
  | 'accounts_payable'
  | 'grn_clearing'
  | 'output_tax_payable'
  | 'other_current_liability'
  | 'owner_equity'
  | 'retained_earnings'
  | 'opening_balance_equity'
  | 'sales_revenue'
  | 'sales_returns_contra'
  | 'other_income'
  | 'cogs'
  | 'inventory_adjustment'
  | 'operating_expense'
  | 'rounding_adjustment';

export type SystemAccountKey =
  | 'cash_in_hand'
  | 'primary_bank'
  | 'accounts_receivable'
  | 'inventory_asset'
  | 'damaged_inventory_loss'
  | 'input_cgst'
  | 'input_sgst'
  | 'input_igst'
  | 'accounts_payable'
  | 'grn_clearing'
  | 'output_cgst'
  | 'output_sgst'
  | 'output_igst'
  | 'opening_balance_equity'
  | 'retained_earnings'
  | 'sales_revenue'
  | 'sales_returns_allowance'
  | 'other_shipping_charges_income'
  | 'cogs'
  | 'inventory_shrinkage_adjustment'
  | 'warranty_replacement_expense'
  | 'purchase_price_variance'
  | 'rounding_adjustment';

export interface LedgerAccount {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  description?: string;
  accountType: AccountType;
  subType: AccountSubType;
  normalBalance: NormalBalance;
  parentAccountId?: string | null;
  systemKey?: SystemAccountKey;
  isSystemControl: boolean;
  allowDirectPosting: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Account enriched with balances strictly derived from posted GL journal lines */
export interface LedgerAccountBalanceView extends LedgerAccount {
  postedDebitMinor: MoneyMinor;
  postedCreditMinor: MoneyMinor;
  netBalanceMinor: MoneyMinor;
  postedDebit: DecimalString;
  postedCredit: DecimalString;
  netBalance: DecimalString;
  journalLineCount: number;
}

export interface CreateLedgerAccountPayload {
  code: string;
  name: string;
  description?: string;
  accountType: AccountType;
  subType: AccountSubType;
  parentAccountId?: string | null;
  allowDirectPosting: boolean;
}

export interface UpdateLedgerAccountPayload {
  name?: string;
  description?: string;
  isActive?: boolean;
  allowDirectPosting?: boolean;
}

export type FiscalPeriodStatus = 'open' | 'soft_closed' | 'closed';

export interface FiscalPeriod {
  id: string;
  tenantId: string;
  fiscalYearLabel: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: FiscalPeriodStatus;
  closedByName?: string;
  closedAt?: string;
  reopenedByName?: string;
  reopenedAt?: string;
  notes?: string;
}

export type AccountingSourceEventType =
  | 'opening_balance'
  | 'manual'
  | 'journal_reversal'
  | 'grn_receipt'
  | 'purchase_bill'
  | 'supplier_payment'
  | 'debit_note'
  | 'sales_invoice'
  | 'sales_invoice_cancel'
  | 'customer_payment'
  | 'dispatch_cogs'
  | 'credit_note'
  | 'sales_return_inventory'
  | 'purchase_return_inventory'
  | 'inventory_adjustment'
  | 'expense_voucher';

export type JournalStatus = 'draft' | 'posted' | 'reversed';
export type JournalEntryKind = 'standard' | 'opening' | 'automated' | 'reversal';

export interface JournalLine {
  id: string;
  lineNumber: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  debitMinor: MoneyMinor;
  creditMinor: MoneyMinor;
  debitAmount: DecimalString;
  creditAmount: DecimalString;
  description?: string;
  partyType?: 'customer' | 'supplier';
  partyId?: string;
  partyName?: string;
}

export interface JournalAuditEvent {
  id: string;
  action: 'created' | 'updated' | 'posted' | 'reversed' | 'deleted_draft';
  actorName: string;
  details: string;
  timestamp: string;
}

export interface JournalEntry {
  id: string;
  tenantId: string;
  journalNumber: string;
  entryDate: string;
  periodId: string;
  periodName: string;
  status: JournalStatus;
  entryKind: JournalEntryKind;
  reference?: string;
  memo: string;
  sourceEventType: AccountingSourceEventType;
  sourceEventId?: string;
  sourceDocumentNumber?: string;
  idempotencyKey: string;
  reversedJournalId?: string;
  reversedJournalNumber?: string;
  reversedByJournalId?: string;
  reversedByJournalNumber?: string;
  reversalReason?: string;
  lines: JournalLine[];
  totalDebitMinor: MoneyMinor;
  totalCreditMinor: MoneyMinor;
  totalDebit: DecimalString;
  totalCredit: DecimalString;
  currency: string;
  auditTrail: JournalAuditEvent[];
  createdByName: string;
  postedByName?: string;
  postedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateManualJournalPayload {
  entryDate: string;
  reference?: string;
  memo: string;
  postImmediately?: boolean;
  allowSoftClosedOverride?: boolean;
  idempotencyKey?: string;
  lines: Array<{
    accountId: string;
    debitAmount: DecimalString;
    creditAmount: DecimalString;
    description?: string;
    partyType?: 'customer' | 'supplier';
    partyId?: string;
  }>;
}

export interface ReverseJournalPayload {
  reversalDate: string;
  reason: string;
  allowSoftClosedOverride?: boolean;
}

export interface GeneralLedgerRow {
  id: string;
  journalId: string;
  journalNumber: string;
  entryDate: string;
  periodName: string;
  sourceEventType: AccountingSourceEventType;
  sourceDocumentNumber?: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  partyName?: string;
  description: string;
  debitMinor: MoneyMinor;
  creditMinor: MoneyMinor;
  debitAmount: DecimalString;
  creditAmount: DecimalString;
  runningBalanceMinor: MoneyMinor;
  runningBalance: DecimalString;
}

export interface GeneralLedgerResponse {
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  normalBalance?: NormalBalance;
  openingBalanceMinor: MoneyMinor;
  openingBalance: DecimalString;
  closingBalanceMinor: MoneyMinor;
  closingBalance: DecimalString;
  rows: GeneralLedgerRow[];
}

export interface TrialBalanceRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  debitMinor: MoneyMinor;
  creditMinor: MoneyMinor;
  debitAmount: DecimalString;
  creditAmount: DecimalString;
  netBalanceMinor: MoneyMinor;
  netBalance: DecimalString;
}

export interface TrialBalanceReport {
  asOfDate: string;
  periodId?: string;
  currency: string;
  rows: TrialBalanceRow[];
  totalDebitMinor: MoneyMinor;
  totalCreditMinor: MoneyMinor;
  totalDebit: DecimalString;
  totalCredit: DecimalString;
  isBalanced: boolean;
}

export interface StatementSectionLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  subType: AccountSubType;
  amountMinor: MoneyMinor;
  amount: DecimalString;
}

export interface CashFlowLineItem {
  accountId: string;
  accountCode: string;
  accountName: string;
  subType: AccountSubType;
  cashEffectMinor: MoneyMinor;
  cashEffect: DecimalString;
}

export interface CashFlowStatementReport {
  dateFrom: string;
  dateTo: string;
  currency: string;
  netProfitMinor: MoneyMinor;
  netProfit: DecimalString;
  workingCapitalAdjustments: CashFlowLineItem[];
  operatingWorkingCapitalTotalMinor: MoneyMinor;
  operatingWorkingCapitalTotal: DecimalString;
  netCashFromOperatingMinor: MoneyMinor;
  netCashFromOperating: DecimalString;
  investingActivities: CashFlowLineItem[];
  netCashFromInvestingMinor: MoneyMinor;
  netCashFromInvesting: DecimalString;
  financingActivities: CashFlowLineItem[];
  netCashFromFinancingMinor: MoneyMinor;
  netCashFromFinancing: DecimalString;
  openingCashMinor: MoneyMinor;
  openingCash: DecimalString;
  netCashChangeMinor: MoneyMinor;
  netCashChange: DecimalString;
  closingCashMinor: MoneyMinor;
  closingCash: DecimalString;
  glClosingCashMinor: MoneyMinor;
  glClosingCash: DecimalString;
  varianceMinor: MoneyMinor;
  reconcilesToCashAccounts: boolean;
}

export interface FinancialStatementsReport {
  dateFrom: string;
  dateTo: string;
  currency: string;
  profitAndLoss: {
    revenueLines: StatementSectionLine[];
    totalRevenueMinor: MoneyMinor;
    totalRevenue: DecimalString;
    cogsLines: StatementSectionLine[];
    totalCogsMinor: MoneyMinor;
    totalCogs: DecimalString;
    grossProfitMinor: MoneyMinor;
    grossProfit: DecimalString;
    operatingExpenseLines: StatementSectionLine[];
    totalOperatingExpenseMinor: MoneyMinor;
    totalOperatingExpense: DecimalString;
    netProfitMinor: MoneyMinor;
    netProfit: DecimalString;
  };
  balanceSheet: {
    asOfDate: string;
    assetLines: StatementSectionLine[];
    totalAssetsMinor: MoneyMinor;
    totalAssets: DecimalString;
    liabilityLines: StatementSectionLine[];
    totalLiabilitiesMinor: MoneyMinor;
    totalLiabilities: DecimalString;
    equityLines: StatementSectionLine[];
    currentEarningsMinor: MoneyMinor;
    currentEarnings: DecimalString;
    totalEquityMinor: MoneyMinor;
    totalEquity: DecimalString;
    totalLiabilitiesAndEquityMinor: MoneyMinor;
    totalLiabilitiesAndEquity: DecimalString;
    varianceMinor: MoneyMinor;
    isBalanced: boolean;
  };
  cashFlowStatement: CashFlowStatementReport;
}

export interface AgingBucketsMinor {
  current: MoneyMinor;
  days1To30: MoneyMinor;
  days31To60: MoneyMinor;
  days61To90: MoneyMinor;
  days90Plus: MoneyMinor;
}

export interface SubledgerPartyRow {
  partyId: string;
  partyCode: string;
  partyName: string;
  taxRegistrationType: string;
  gstin?: string;
  creditLimitMinor: MoneyMinor;
  openingBalanceMinor: MoneyMinor;
  billedMinor: MoneyMinor;
  paidMinor: MoneyMinor;
  notesMinor: MoneyMinor;
  closingBalanceMinor: MoneyMinor;
  openingBalance: DecimalString;
  billedTotal: DecimalString;
  paidTotal: DecimalString;
  notesTotal: DecimalString;
  closingBalance: DecimalString;
  aging: {
    current: DecimalString;
    days1To30: DecimalString;
    days31To60: DecimalString;
    days61To90: DecimalString;
    days90Plus: DecimalString;
  };
}

export interface SubledgerOpenDocument {
  documentId: string;
  documentNumber: string;
  documentDate: string;
  dueDate: string;
  daysOverdue: number;
  partyId: string;
  partyName: string;
  grandTotal: DecimalString;
  paidAmount: DecimalString;
  notesAmount: DecimalString;
  outstandingAmount: DecimalString;
  status: string;
}

export interface SubledgerSummaryReport {
  type: 'receivable' | 'payable';
  asOfDate: string;
  currency: string;
  controlAccountCode: string;
  controlAccountName: string;
  controlAccountBalanceMinor: MoneyMinor;
  controlAccountBalance: DecimalString;
  subledgerTotalMinor: MoneyMinor;
  subledgerTotal: DecimalString;
  varianceMinor: MoneyMinor;
  reconciled: boolean;
  parties: SubledgerPartyRow[];
  openDocuments: SubledgerOpenDocument[];
}

export interface CashBankAccount {
  id: string;
  tenantId: string;
  accountName: string;
  accountKind: 'cash' | 'bank';
  bankName?: string;
  accountNumberMasked?: string;
  ifscCode?: string;
  glAccountId: string;
  glAccountCode: string;
  glAccountName: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
  bookBalanceMinor: MoneyMinor;
  bookBalance: DecimalString;
  unreconciledStatementCount: number;
  createdAt: string;
}

export interface CreateCashBankAccountPayload {
  accountName: string;
  accountKind: 'cash' | 'bank';
  bankName?: string;
  accountNumberMasked?: string;
  ifscCode?: string;
  glAccountId: string;
  isDefault?: boolean;
}

export interface BankStatementLine {
  id: string;
  tenantId: string;
  bankAccountId: string;
  statementDate: string;
  description: string;
  reference: string;
  direction: 'deposit' | 'withdrawal';
  amountMinor: MoneyMinor;
  amount: DecimalString;
  status: 'unmatched' | 'matched' | 'excluded';
  matchedJournalId?: string;
  matchedJournalNumber?: string;
  matchedAt?: string;
  createdAt: string;
}

export interface CreateStatementLinePayload {
  bankAccountId: string;
  statementDate: string;
  description: string;
  reference: string;
  direction: 'deposit' | 'withdrawal';
  amount: DecimalString;
}

export type ExpenseVoucherStatus = 'draft' | 'approved' | 'posted' | 'cancelled';

export interface ExpenseVoucher {
  id: string;
  tenantId: string;
  voucherNumber: string;
  expenseDate: string;
  categoryAccountId: string;
  categoryAccountCode: string;
  categoryAccountName: string;
  vendorName: string;
  vendorGstin?: string;
  supplierId?: string;
  description: string;
  supplyType: TaxSupplyType;
  gstRate: number;
  taxEligibleForItc: boolean;
  taxableMinor: MoneyMinor;
  cgstMinor: MoneyMinor;
  sgstMinor: MoneyMinor;
  igstMinor: MoneyMinor;
  totalMinor: MoneyMinor;
  taxableAmount: DecimalString;
  cgstAmount: DecimalString;
  sgstAmount: DecimalString;
  igstAmount: DecimalString;
  totalAmount: DecimalString;
  settlementMode: 'paid_immediately' | 'accounts_payable';
  paymentAccountId?: string;
  paymentAccountName?: string;
  status: ExpenseVoucherStatus;
  postedJournalId?: string;
  postedJournalNumber?: string;
  createdByName: string;
  approvedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExpenseVoucherPayload {
  expenseDate: string;
  categoryAccountId: string;
  vendorName: string;
  vendorGstin?: string;
  supplierId?: string;
  description: string;
  supplyType: TaxSupplyType;
  taxableAmount: DecimalString;
  gstRate: number;
  taxEligibleForItc: boolean;
  settlementMode: 'paid_immediately' | 'accounts_payable';
  paymentAccountId?: string;
  postImmediately?: boolean;
  idempotencyKey?: string;
}

export interface GstTaxTransactionRow {
  id: string;
  date: string;
  documentType:
    | 'Sales Invoice'
    | 'Credit Note'
    | 'Purchase Bill'
    | 'Debit Note'
    | 'Expense Voucher';
  documentNumber: string;
  partyName: string;
  partyGstin?: string;
  supplyType: TaxSupplyType;
  taxableAmount: DecimalString;
  cgstAmount: DecimalString;
  sgstAmount: DecimalString;
  igstAmount: DecimalString;
  taxEffect: 'output_liability' | 'output_reduction' | 'input_itc' | 'input_reduction' | 'blocked_itc';
  journalNumber?: string;
}

export interface GstTaxReport {
  tenantTaxType: string;
  tenantGstin?: string;
  gstSupported: boolean;
  regimeNote: string;
  dateFrom: string;
  dateTo: string;
  currency: string;
  outputCgst: DecimalString;
  outputSgst: DecimalString;
  outputIgst: DecimalString;
  outputGrossTotal: DecimalString;
  outputCreditNoteAdjustment: DecimalString;
  netOutputTax: DecimalString;
  inputCgst: DecimalString;
  inputSgst: DecimalString;
  inputIgst: DecimalString;
  inputGrossItc: DecimalString;
  inputDebitNoteAdjustment: DecimalString;
  netEligibleItc: DecimalString;
  blockedItcTax: DecimalString;
  netGstPayable: DecimalString;
  glOutputTaxBalance: DecimalString;
  glInputItcBalance: DecimalString;
  transactions: GstTaxTransactionRow[];
}

export interface FinanceDashboardMetrics {
  currency: string;
  currentPeriodName: string;
  currentPeriodStatus: FiscalPeriodStatus;
  cashAndBankBalance: DecimalString;
  accountsReceivable: DecimalString;
  accountsPayable: DecimalString;
  inventoryValuation: DecimalString;
  periodRevenue: DecimalString;
  periodExpensesAndCogs: DecimalString;
  periodNetProfit: DecimalString;
  netGstPayable: DecimalString;
  postedJournalsCount: number;
  draftJournalsCount: number;
  unreconciledBankLinesCount: number;
  trialBalanceBalanced: boolean;
  recentJournals: JournalEntry[];
}
