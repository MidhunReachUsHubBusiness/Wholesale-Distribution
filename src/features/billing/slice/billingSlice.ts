import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { billingService } from '@/features/billing/services/billingService';
import type {
  CreditNote,
  DebitNote,
  PaymentRecord,
  PurchaseBill,
  SalesInvoice,
} from '@/features/billing/types/billing';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface BillingState {
  invoices: SalesInvoice[];
  invoicesTotal: number;
  invoicesPage: number;
  invoicesTotalPages: number;
  purchaseBills: PurchaseBill[];
  payments: PaymentRecord[];
  creditNotes: CreditNote[];
  debitNotes: DebitNote[];
  loading: boolean;
  error: string | null;
}

const initialState: BillingState = {
  invoices: [],
  invoicesTotal: 0,
  invoicesPage: 1,
  invoicesTotalPages: 1,
  purchaseBills: [],
  payments: [],
  creditNotes: [],
  debitNotes: [],
  loading: false,
  error: null,
};

export const fetchSalesInvoices = createAsyncThunk<
  Awaited<ReturnType<typeof billingService.getInvoices>>,
  { tenantId: string; params?: Parameters<typeof billingService.getInvoices>[1] },
  { rejectValue: ApiError }
>('billing/fetchInvoices', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await billingService.getInvoices(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPurchaseBills = createAsyncThunk<
  PurchaseBill[],
  { tenantId: string; params?: { search?: string; status?: string } },
  { rejectValue: ApiError }
>('billing/fetchPurchaseBills', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await billingService.getPurchaseBills(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchBillingNotes = createAsyncThunk<
  { creditNotes: CreditNote[]; debitNotes: DebitNote[] },
  string,
  { rejectValue: ApiError }
>('billing/fetchNotes', async (tenantId, { rejectWithValue }) => {
  try {
    const [creditNotes, debitNotes] = await Promise.all([
      billingService.getCreditNotes(tenantId),
      billingService.getDebitNotes(tenantId),
    ]);
    return { creditNotes, debitNotes };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchBillingPayments = createAsyncThunk<
  PaymentRecord[],
  { tenantId: string; params?: { direction?: string; documentId?: string } },
  { rejectValue: ApiError }
>('billing/fetchPayments', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await billingService.getPayments(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const billingSlice = createSlice({
  name: 'billing',
  initialState,
  reducers: {
    resetBillingState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSalesInvoices.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchSalesInvoices.fulfilled, (s, a) => {
        s.loading = false;
        s.invoices = a.payload.items;
        s.invoicesTotal = a.payload.total;
        s.invoicesPage = a.payload.page;
        s.invoicesTotalPages = a.payload.totalPages;
      })
      .addCase(fetchSalesInvoices.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load sales invoices';
      })
      .addCase(fetchPurchaseBills.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPurchaseBills.fulfilled, (s, a) => {
        s.loading = false;
        s.purchaseBills = a.payload;
      })
      .addCase(fetchPurchaseBills.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load purchase bills';
      })
      .addCase(fetchBillingNotes.fulfilled, (s, a) => {
        s.loading = false;
        s.creditNotes = a.payload.creditNotes;
        s.debitNotes = a.payload.debitNotes;
      })
      .addCase(fetchBillingPayments.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchBillingPayments.fulfilled, (s, a) => {
        s.loading = false;
        s.payments = a.payload;
      })
      .addCase(fetchBillingPayments.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load payment transactions';
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetBillingState } = billingSlice.actions;
export default billingSlice.reducer;
