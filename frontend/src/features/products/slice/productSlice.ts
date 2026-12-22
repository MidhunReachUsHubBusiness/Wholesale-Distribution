import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { productService } from '@/features/products/services/productService';
import type {
  Product,
  ProductBrand,
  ProductCategory,
  ProductListParams,
  UnitOfMeasurement,
} from '@/features/products/types/product';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface ProductState {
  items: Product[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categories: ProductCategory[];
  brands: ProductBrand[];
  units: UnitOfMeasurement[];
  loading: boolean;
  error: string | null;
}

const initialState: ProductState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 8,
  totalPages: 1,
  categories: [],
  brands: [],
  units: [],
  loading: false,
  error: null,
};

export const fetchProducts = createAsyncThunk<
  Awaited<ReturnType<typeof productService.getProducts>>,
  { tenantId: string; params?: ProductListParams },
  { rejectValue: ApiError }
>('products/fetchList', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await productService.getProducts(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchProductTaxonomies = createAsyncThunk<
  { categories: ProductCategory[]; brands: ProductBrand[]; units: UnitOfMeasurement[] },
  string,
  { rejectValue: ApiError }
>('products/fetchTaxonomies', async (tenantId, { rejectWithValue }) => {
  try {
    const [categories, brands, units] = await Promise.all([
      productService.getCategories(tenantId),
      productService.getBrands(tenantId),
      productService.getUnits(tenantId),
    ]);
    return { categories, brands, units };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const productSlice = createSlice({
  name: 'products',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchProducts.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchProducts.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload.items;
        state.total = action.payload.total;
        state.page = action.payload.page;
        state.pageSize = action.payload.pageSize;
        state.totalPages = action.payload.totalPages;
      })
      .addCase(fetchProducts.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message ?? 'Failed to load products';
      })
      .addCase(fetchProductTaxonomies.fulfilled, (state, action) => {
        state.categories = action.payload.categories;
        state.brands = action.payload.brands;
        state.units = action.payload.units;
      });
  },
});

export default productSlice.reducer;
