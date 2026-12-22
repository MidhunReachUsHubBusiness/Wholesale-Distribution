import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { customerService } from '@/features/customers/services/customerService';
import type {
  Customer,
  CustomerGroup,
  CustomerListParams,
} from '@/features/customers/types/customer';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface CustomerState {
  items: Customer[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  groups: CustomerGroup[];
  loading: boolean;
  error: string | null;
}

const initialState: CustomerState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 8,
  totalPages: 1,
  groups: [],
  loading: false,
  error: null,
};

export const fetchCustomers = createAsyncThunk<
  Awaited<ReturnType<typeof customerService.getCustomers>>,
  { tenantId: string; params?: CustomerListParams },
  { rejectValue: ApiError }
>('customers/fetchList', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await customerService.getCustomers(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchCustomerGroups = createAsyncThunk<
  CustomerGroup[],
  string,
  { rejectValue: ApiError }
>('customers/fetchGroups', async (tenantId, { rejectWithValue }) => {
  try {
    return await customerService.getCustomerGroups(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const customerSlice = createSlice({
  name: 'customers',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchCustomers.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchCustomers.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.items;
        state.total = action.payload.total;
        state.page = action.payload.page;
        state.pageSize = action.payload.pageSize;
        state.totalPages = action.payload.totalPages;
      })
      .addCase(fetchCustomers.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load customers';
      })
      .addCase(fetchCustomerGroups.fulfilled, (state, action) => {
        state.groups = action.payload;
      });
  },
});

export default customerSlice.reducer;
