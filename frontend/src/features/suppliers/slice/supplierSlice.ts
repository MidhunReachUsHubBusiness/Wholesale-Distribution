import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { supplierService } from '@/features/suppliers/services/supplierService';
import type { Supplier, SupplierListParams } from '@/features/suppliers/types/supplier';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface SupplierState {
  items: Supplier[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
}

const initialState: SupplierState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 8,
  totalPages: 1,
  loading: false,
  error: null,
};

export const fetchSuppliers = createAsyncThunk<
  Awaited<ReturnType<typeof supplierService.getSuppliers>>,
  { tenantId: string; params?: SupplierListParams },
  { rejectValue: ApiError }
>('suppliers/fetchList', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await supplierService.getSuppliers(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const supplierSlice = createSlice({
  name: 'suppliers',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchSuppliers.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchSuppliers.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.items;
        state.total = action.payload.total;
        state.page = action.payload.page;
        state.pageSize = action.payload.pageSize;
        state.totalPages = action.payload.totalPages;
      })
      .addCase(fetchSuppliers.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load suppliers';
      });
  },
});

export default supplierSlice.reducer;
