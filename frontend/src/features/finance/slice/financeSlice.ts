import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { financeService } from '@/features/finance/services/financeService';
import type {
  CashBankAccount,
  ExpenseVoucher,
  FinanceDashboardMetrics,
  FiscalPeriod,
  JournalEntry,
  LedgerAccountBalanceView,
} from '@/features/finance/types/accounting';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface FinanceState {
  dashboard: FinanceDashboardMetrics | null;
  accounts: LedgerAccountBalanceView[];
  periods: FiscalPeriod[];
  journals: JournalEntry[];
  journalsTotal: number;
  journalsPage: number;
  journalsTotalPages: number;
  bankAccounts: CashBankAccount[];
  expenses: ExpenseVoucher[];
  loading: boolean;
  error: string | null;
}

const initialState: FinanceState = {
  dashboard: null,
  accounts: [],
  periods: [],
  journals: [],
  journalsTotal: 0,
  journalsPage: 1,
  journalsTotalPages: 1,
  bankAccounts: [],
  expenses: [],
  loading: false,
  error: null,
};

export const fetchFinanceDashboard = createAsyncThunk<
  FinanceDashboardMetrics,
  string,
  { rejectValue: ApiError }
>('finance/fetchDashboard', async (tenantId, { rejectWithValue }) => {
  try {
    return await financeService.getDashboard(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchLedgerAccounts = createAsyncThunk<
  LedgerAccountBalanceView[],
  { tenantId: string; params?: Parameters<typeof financeService.getAccounts>[1] },
  { rejectValue: ApiError }
>('finance/fetchAccounts', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await financeService.getAccounts(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchFiscalPeriods = createAsyncThunk<
  FiscalPeriod[],
  string,
  { rejectValue: ApiError }
>('finance/fetchPeriods', async (tenantId, { rejectWithValue }) => {
  try {
    return await financeService.getPeriods(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchJournals = createAsyncThunk<
  Awaited<ReturnType<typeof financeService.getJournals>>,
  { tenantId: string; params?: Parameters<typeof financeService.getJournals>[1] },
  { rejectValue: ApiError }
>('finance/fetchJournals', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await financeService.getJournals(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchBankAccounts = createAsyncThunk<
  CashBankAccount[],
  string,
  { rejectValue: ApiError }
>('finance/fetchBankAccounts', async (tenantId, { rejectWithValue }) => {
  try {
    return await financeService.getBankAccounts(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchExpenses = createAsyncThunk<
  ExpenseVoucher[],
  { tenantId: string; params?: { status?: string; search?: string } },
  { rejectValue: ApiError }
>('finance/fetchExpenses', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await financeService.getExpenses(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const financeSlice = createSlice({
  name: 'finance',
  initialState,
  reducers: {
    resetFinanceState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchFinanceDashboard.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchFinanceDashboard.fulfilled, (s, a) => {
        s.loading = false;
        s.dashboard = a.payload;
      })
      .addCase(fetchFinanceDashboard.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load finance dashboard';
      })
      .addCase(fetchLedgerAccounts.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchLedgerAccounts.fulfilled, (s, a) => {
        s.loading = false;
        s.accounts = a.payload;
      })
      .addCase(fetchLedgerAccounts.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load Chart of Accounts';
      })
      .addCase(fetchFiscalPeriods.fulfilled, (s, a) => {
        s.loading = false;
        s.periods = a.payload;
      })
      .addCase(fetchJournals.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchJournals.fulfilled, (s, a) => {
        s.loading = false;
        s.journals = a.payload.items;
        s.journalsTotal = a.payload.total;
        s.journalsPage = a.payload.page;
        s.journalsTotalPages = a.payload.totalPages;
      })
      .addCase(fetchJournals.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load journals';
      })
      .addCase(fetchBankAccounts.fulfilled, (s, a) => {
        s.loading = false;
        s.bankAccounts = a.payload;
      })
      .addCase(fetchExpenses.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchExpenses.fulfilled, (s, a) => {
        s.loading = false;
        s.expenses = a.payload;
      })
      .addCase(fetchExpenses.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load expenses';
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetFinanceState } = financeSlice.actions;
export default financeSlice.reducer;
