import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import type {
  InventoryBatch,
  InventoryStockView,
  InventorySummaryMetrics,
  LowStockItem,
  PurchaseRequisition,
  StockMovement,
  StockMovementParams,
  StockOverviewParams,
  StockTransfer,
} from '@/features/inventory/types/inventory';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface InventoryState {
  metrics: InventorySummaryMetrics | null;
  stocks: InventoryStockView[];
  stocksTotal: number;
  stocksPage: number;
  stocksTotalPages: number;
  movements: StockMovement[];
  movementsTotal: number;
  movementsPage: number;
  movementsTotalPages: number;
  transfers: StockTransfer[];
  lowStockItems: LowStockItem[];
  requisitions: PurchaseRequisition[];
  batches: InventoryBatch[];
  loading: boolean;
  error: string | null;
}

const initialState: InventoryState = {
  metrics: null,
  stocks: [],
  stocksTotal: 0,
  stocksPage: 1,
  stocksTotalPages: 1,
  movements: [],
  movementsTotal: 0,
  movementsPage: 1,
  movementsTotalPages: 1,
  transfers: [],
  lowStockItems: [],
  requisitions: [],
  batches: [],
  loading: false,
  error: null,
};

export const fetchInventoryOverview = createAsyncThunk<
  Awaited<ReturnType<typeof inventoryService.getStockOverview>>,
  { tenantId: string; params?: StockOverviewParams },
  { rejectValue: ApiError }
>('inventory/fetchOverview', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await inventoryService.getStockOverview(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchStockMovements = createAsyncThunk<
  Awaited<ReturnType<typeof inventoryService.getStockMovements>>,
  { tenantId: string; params?: StockMovementParams },
  { rejectValue: ApiError }
>('inventory/fetchMovements', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await inventoryService.getStockMovements(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchStockTransfers = createAsyncThunk<
  StockTransfer[],
  string,
  { rejectValue: ApiError }
>('inventory/fetchTransfers', async (tenantId, { rejectWithValue }) => {
  try {
    return await inventoryService.getTransfers(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchLowStock = createAsyncThunk<
  { items: LowStockItem[]; requisitions: PurchaseRequisition[] },
  { tenantId: string; warehouseId?: string; search?: string },
  { rejectValue: ApiError }
>('inventory/fetchLowStock', async ({ tenantId, warehouseId, search }, { rejectWithValue }) => {
  try {
    const [items, requisitions] = await Promise.all([
      inventoryService.getLowStockProducts(tenantId, { warehouseId, search }),
      inventoryService.getPurchaseRequisitions(tenantId),
    ]);
    return { items, requisitions };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const inventorySlice = createSlice({
  name: 'inventory',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchInventoryOverview.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchInventoryOverview.fulfilled, (state, action) => {
        state.loading = false;
        state.metrics = action.payload.metrics;
        state.stocks = action.payload.items;
        state.stocksTotal = action.payload.total;
        state.stocksPage = action.payload.page;
        state.stocksTotalPages = action.payload.totalPages;
      })
      .addCase(fetchInventoryOverview.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load stock overview';
      })
      .addCase(fetchStockMovements.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchStockMovements.fulfilled, (state, action) => {
        state.loading = false;
        state.movements = action.payload.items;
        state.movementsTotal = action.payload.total;
        state.movementsPage = action.payload.page;
        state.movementsTotalPages = action.payload.totalPages;
      })
      .addCase(fetchStockMovements.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load movements';
      })
      .addCase(fetchStockTransfers.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchStockTransfers.fulfilled, (state, action) => {
        state.loading = false;
        state.transfers = action.payload;
      })
      .addCase(fetchStockTransfers.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchLowStock.fulfilled, (state, action) => {
        state.lowStockItems = action.payload.items;
        state.requisitions = action.payload.requisitions;
      });
  },
});

export default inventorySlice.reducer;
