import { configureStore } from '@reduxjs/toolkit';
import authReducer from '@/features/auth/slice/authSlice';
import settingsReducer from '@/features/business-settings/slice/settingsSlice';
import customerReducer from '@/features/customers/slice/customerSlice';
import employeesReducer from '@/features/employees/slice/employeeSlice';
import inventoryReducer from '@/features/inventory/slice/inventorySlice';
import invitationsReducer from '@/features/invitations/slice/invitationSlice';
import productReducer from '@/features/products/slice/productSlice';
import rolesReducer from '@/features/roles/slice/roleSlice';
import superAdminReducer from '@/features/super-admin/slice/superAdminSlice';
import supplierReducer from '@/features/suppliers/slice/supplierSlice';
import tenantReducer from '@/features/tenants/slice/tenantSlice';
import warehouseReducer from '@/features/warehouses/slice/warehouseSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    tenant: tenantReducer,
    employees: employeesReducer,
    invitations: invitationsReducer,
    roles: rolesReducer,
    settings: settingsReducer,
    superAdmin: superAdminReducer,
    products: productReducer,
    suppliers: supplierReducer,
    customers: customerReducer,
    warehouses: warehouseReducer,
    inventory: inventoryReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
