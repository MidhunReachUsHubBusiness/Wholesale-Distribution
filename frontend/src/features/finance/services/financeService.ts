import type {
  BankStatementLine,
  CashBankAccount,
  CashFlowStatementReport,
  CreateCashBankAccountPayload,
  CreateExpenseVoucherPayload,
  CreateLedgerAccountPayload,
  CreateManualJournalPayload,
  CreateStatementLinePayload,
  ExpenseVoucher,
  FinancialStatementsReport,
  FinanceDashboardMetrics,
  FiscalPeriod,
  GeneralLedgerResponse,
  GstTaxReport,
  JournalEntry,
  LedgerAccountBalanceView,
  ReverseJournalPayload,
  SubledgerSummaryReport,
  TrialBalanceReport,
  UpdateLedgerAccountPayload,
} from '@/features/finance/types/accounting';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const financeService = {
  async getDashboard(tenantId: string): Promise<FinanceDashboardMetrics> {
    return apiGet<FinanceDashboardMetrics>(API_ENDPOINTS.finance.dashboard(tenantId));
  },

  async getAccounts(
    tenantId: string,
    params?: { type?: string; search?: string; activeOnly?: boolean },
  ): Promise<LedgerAccountBalanceView[]> {
    return apiGet<LedgerAccountBalanceView[]>(API_ENDPOINTS.finance.accounts(tenantId), { params });
  },

  async createAccount(
    tenantId: string,
    payload: CreateLedgerAccountPayload,
  ): Promise<LedgerAccountBalanceView> {
    return apiPost<LedgerAccountBalanceView, CreateLedgerAccountPayload>(
      API_ENDPOINTS.finance.accounts(tenantId),
      payload,
    );
  },

  async updateAccount(
    tenantId: string,
    accountId: string,
    payload: UpdateLedgerAccountPayload,
  ): Promise<LedgerAccountBalanceView> {
    return apiPatch<LedgerAccountBalanceView, UpdateLedgerAccountPayload>(
      API_ENDPOINTS.finance.accountDetail(tenantId, accountId),
      payload,
    );
  },

  async getPeriods(tenantId: string): Promise<FiscalPeriod[]> {
    return apiGet<FiscalPeriod[]>(API_ENDPOINTS.finance.periods(tenantId));
  },

  async periodAction(
    tenantId: string,
    periodId: string,
    action: 'soft-close' | 'close' | 'reopen',
    notes?: string,
  ): Promise<FiscalPeriod> {
    return apiPost<FiscalPeriod>(API_ENDPOINTS.finance.periodAction(tenantId, periodId, action), {
      notes,
    });
  },

  async getJournals(
    tenantId: string,
    params?: {
      search?: string;
      status?: string;
      sourceEventType?: string;
      periodId?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<PaginatedResponse<JournalEntry>> {
    return apiGet<PaginatedResponse<JournalEntry>>(API_ENDPOINTS.finance.journals(tenantId), {
      params,
    });
  },

  async getJournalById(tenantId: string, journalId: string): Promise<JournalEntry> {
    return apiGet<JournalEntry>(API_ENDPOINTS.finance.journalDetail(tenantId, journalId));
  },

  async createJournal(
    tenantId: string,
    payload: CreateManualJournalPayload,
  ): Promise<JournalEntry> {
    return apiPost<JournalEntry, CreateManualJournalPayload>(
      API_ENDPOINTS.finance.journals(tenantId),
      payload,
    );
  },

  async postJournal(
    tenantId: string,
    journalId: string,
    allowSoftClosedOverride = false,
  ): Promise<JournalEntry> {
    return apiPost<JournalEntry>(API_ENDPOINTS.finance.journalAction(tenantId, journalId, 'post'), {
      allowSoftClosedOverride,
    });
  },

  async reverseJournal(
    tenantId: string,
    journalId: string,
    payload: ReverseJournalPayload,
  ): Promise<{ original: JournalEntry; reversal: JournalEntry }> {
    return apiPost(API_ENDPOINTS.finance.journalAction(tenantId, journalId, 'reverse'), payload);
  },

  async discardDraftJournal(tenantId: string, journalId: string): Promise<{ discardedId: string }> {
    return apiPost(API_ENDPOINTS.finance.journalAction(tenantId, journalId, 'discard'), {});
  },

  async getGeneralLedger(
    tenantId: string,
    params?: { accountId?: string; dateFrom?: string; dateTo?: string; search?: string },
  ): Promise<GeneralLedgerResponse> {
    return apiGet<GeneralLedgerResponse>(API_ENDPOINTS.finance.generalLedger(tenantId), { params });
  },

  async getTrialBalance(
    tenantId: string,
    params?: { asOfDate?: string; periodId?: string },
  ): Promise<TrialBalanceReport> {
    return apiGet<TrialBalanceReport>(API_ENDPOINTS.finance.trialBalance(tenantId), { params });
  },

  async getFinancialStatements(
    tenantId: string,
    params?: { dateFrom?: string; dateTo?: string },
  ): Promise<FinancialStatementsReport> {
    return apiGet<FinancialStatementsReport>(API_ENDPOINTS.finance.statements(tenantId), { params });
  },

  async getCashFlowStatement(
    tenantId: string,
    params?: { dateFrom?: string; dateTo?: string },
  ): Promise<CashFlowStatementReport> {
    return apiGet<CashFlowStatementReport>(API_ENDPOINTS.finance.cashFlowStatement(tenantId), { params });
  },

  async getSubledger(
    tenantId: string,
    params: { type: 'receivable' | 'payable'; asOfDate?: string },
  ): Promise<SubledgerSummaryReport> {
    return apiGet<SubledgerSummaryReport>(API_ENDPOINTS.finance.subledgers(tenantId), { params });
  },

  async getBankAccounts(tenantId: string): Promise<CashBankAccount[]> {
    return apiGet<CashBankAccount[]>(API_ENDPOINTS.finance.bankAccounts(tenantId));
  },

  async createBankAccount(
    tenantId: string,
    payload: CreateCashBankAccountPayload,
  ): Promise<CashBankAccount> {
    return apiPost<CashBankAccount, CreateCashBankAccountPayload>(
      API_ENDPOINTS.finance.bankAccounts(tenantId),
      payload,
    );
  },

  async updateBankAccount(
    tenantId: string,
    accountId: string,
    payload: Partial<CashBankAccount>,
  ): Promise<CashBankAccount> {
    return apiPatch<CashBankAccount>(
      API_ENDPOINTS.finance.bankAccountDetail(tenantId, accountId),
      payload,
    );
  },

  async getReconciliationLines(
    tenantId: string,
    bankAccountId?: string,
  ): Promise<{ lines: BankStatementLine[]; candidateJournals: JournalEntry[] }> {
    return apiGet(API_ENDPOINTS.finance.statementLines(tenantId), {
      params: bankAccountId ? { bankAccountId } : undefined,
    });
  },

  async addStatementLine(
    tenantId: string,
    payload: CreateStatementLinePayload,
  ): Promise<BankStatementLine> {
    return apiPost<BankStatementLine, CreateStatementLinePayload>(
      API_ENDPOINTS.finance.statementLines(tenantId),
      payload,
    );
  },

  async reconciliationAction(
    tenantId: string,
    lineId: string,
    action: 'match' | 'unmatch' | 'exclude',
    payload?: { journalId?: string },
  ): Promise<BankStatementLine> {
    return apiPost<BankStatementLine>(
      API_ENDPOINTS.finance.reconcileAction(tenantId, lineId, action),
      payload ?? {},
    );
  },

  async getExpenses(
    tenantId: string,
    params?: { status?: string; search?: string },
  ): Promise<ExpenseVoucher[]> {
    return apiGet<ExpenseVoucher[]>(API_ENDPOINTS.finance.expenses(tenantId), { params });
  },

  async createExpense(
    tenantId: string,
    payload: CreateExpenseVoucherPayload,
  ): Promise<ExpenseVoucher> {
    return apiPost<ExpenseVoucher, CreateExpenseVoucherPayload>(
      API_ENDPOINTS.finance.expenses(tenantId),
      payload,
    );
  },

  async expenseAction(
    tenantId: string,
    expenseId: string,
    action: 'approve' | 'post' | 'cancel',
  ): Promise<ExpenseVoucher> {
    return apiPost<ExpenseVoucher>(
      API_ENDPOINTS.finance.expenseAction(tenantId, expenseId, action),
      {},
    );
  },

  async getGstTaxSummary(
    tenantId: string,
    params?: { dateFrom?: string; dateTo?: string },
  ): Promise<GstTaxReport> {
    return apiGet<GstTaxReport>(API_ENDPOINTS.finance.taxSummary(tenantId), { params });
  },
};
