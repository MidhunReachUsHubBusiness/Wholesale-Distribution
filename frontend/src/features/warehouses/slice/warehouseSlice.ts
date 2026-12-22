import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import type {
  StorageLocation,
  Warehouse,
  WarehouseListParams,
} from '@/features/warehouses/types/warehouse';
import type { ApiError } from '@/types/api';

export interface WarehouseState {
  items: Warehouse[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  locations: StorageLocation[];
  loading: boolean;
  error: string | null;
}

const initialState: WarehouseState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 8,
  totalPages: 1,
  locations: [],
  loading: false,
  error: null,
};

export const fetchWarehouses = createAsyncThunk<
  Awaited<ReturnType<typeof warehouseService.getWarehouses>>,
  { tenantId: string; params?: WarehouseListParams },
  { rejectValue: ApiError }
>('warehouses/fetchList', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await warehouseService.getWarehouses(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchStorageLocations = createAsyncThunk<
  StorageLocation[],
  { tenantId: string; warehouseId?: string; search?: string },
  { rejectValue: ApiError }
>('warehouses/fetchLocations', async ({ tenantId, warehouseId, search }, { rejectWithValue }) => {
  try {
    return await warehouseService.getStorageLocations(tenantId, { warehouseId, search });
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const warehouseSlice = createSlice({
  name: 'warehouses',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchWarehouses.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchWarehouses.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.items;
        state.total = action.payload.total;
        state.page = action.payload.page;
        state.pageSize = action.payload.pageSize;
        state.totalPages = action.payload.totalPages;
      })
      .addCase(fetchWarehouses.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load warehouses';
      })
      .addCase(fetchStorageLocations.fulfilled, (state, action) => {
        state.locations = action.payload;
      });
  },
});

export default warehouseSlice.reducer;
