import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { returnsService } from '@/features/returns/services/returnsService';
import type {
  PurchaseReturn,
  ReplacementOrder,
  SalesReturn,
} from '@/features/returns/types/returns';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface ReturnsState {
  salesReturns: SalesReturn[];
  purchaseReturns: PurchaseReturn[];
  replacements: ReplacementOrder[];
  loading: boolean;
  error: string | null;
}

const initialState: ReturnsState = {
  salesReturns: [],
  purchaseReturns: [],
  replacements: [],
  loading: false,
  error: null,
};

export const fetchSalesReturns = createAsyncThunk<
  SalesReturn[],
  { tenantId: string; params?: { status?: string; search?: string } },
  { rejectValue: ApiError }
>('returns/fetchSalesReturns', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await returnsService.getSalesReturns(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPurchaseReturns = createAsyncThunk<
  PurchaseReturn[],
  { tenantId: string; params?: { status?: string } },
  { rejectValue: ApiError }
>('returns/fetchPurchaseReturns', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await returnsService.getPurchaseReturns(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchReplacements = createAsyncThunk<
  ReplacementOrder[],
  string,
  { rejectValue: ApiError }
>('returns/fetchReplacements', async (tenantId, { rejectWithValue }) => {
  try {
    return await returnsService.getReplacements(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const returnsSlice = createSlice({
  name: 'returns',
  initialState,
  reducers: {
    resetReturnsState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSalesReturns.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchSalesReturns.fulfilled, (s, a) => {
        s.loading = false;
        s.salesReturns = a.payload;
      })
      .addCase(fetchSalesReturns.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load sales returns';
      })
      .addCase(fetchPurchaseReturns.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPurchaseReturns.fulfilled, (s, a) => {
        s.loading = false;
        s.purchaseReturns = a.payload;
      })
      .addCase(fetchPurchaseReturns.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load purchase returns';
      })
      .addCase(fetchReplacements.fulfilled, (s, a) => {
        s.loading = false;
        s.replacements = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetReturnsState } = returnsSlice.actions;
export default returnsSlice.reducer;
