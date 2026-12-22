import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { employeeService } from '@/features/employees/services/employeeService';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';
import type {
  Employee,
  EmployeeListParams,
  EmployeeStatus,
  UpdateEmployeePayload,
} from '@/types/employee';

export interface EmployeeState {
  items: Employee[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: Required<Pick<EmployeeListParams, 'search' | 'roleId' | 'department' | 'status'>>;
  loading: boolean;
}

const initialState: EmployeeState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 5,
  totalPages: 1,
  filters: {
    search: '',
    roleId: 'all',
    department: 'all',
    status: 'all',
  },
  loading: false,
};

export const fetchEmployees = createAsyncThunk<
  Awaited<ReturnType<typeof employeeService.list>>,
  { tenantId: string; params?: EmployeeListParams },
  { rejectValue: ApiError }
>('employees/fetch', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await employeeService.list(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateEmployeeThunk = createAsyncThunk<
  Employee,
  { tenantId: string; employeeId: string; payload: UpdateEmployeePayload },
  { rejectValue: ApiError }
>('employees/update', async ({ tenantId, employeeId, payload }, { rejectWithValue }) => {
  try {
    return await employeeService.update(tenantId, employeeId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const toggleEmployeeStatusThunk = createAsyncThunk<
  Employee,
  { tenantId: string; employeeId: string; status: EmployeeStatus },
  { rejectValue: ApiError }
>('employees/toggleStatus', async ({ tenantId, employeeId, status }, { rejectWithValue }) => {
  try {
    return await employeeService.toggleStatus(tenantId, employeeId, status);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const employeeSlice = createSlice({
  name: 'employees',
  initialState,
  reducers: {
    setEmployeeFilters(
      state,
      action: PayloadAction<Partial<EmployeeState['filters']>>,
    ) {
      state.filters = { ...state.filters, ...action.payload };
      state.page = 1;
    },
    setEmployeePage(state, action: PayloadAction<number>) {
      state.page = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchEmployees.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchEmployees.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.items;
        state.total = action.payload.total;
        state.page = action.payload.page;
        state.pageSize = action.payload.pageSize;
        state.totalPages = action.payload.totalPages;
      })
      .addCase(fetchEmployees.rejected, (state) => {
        state.loading = false;
      })
      .addCase(updateEmployeeThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((e) => e.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      })
      .addCase(toggleEmployeeStatusThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((e) => e.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      });
  },
});

export const { setEmployeeFilters, setEmployeePage } = employeeSlice.actions;
export default employeeSlice.reducer;
