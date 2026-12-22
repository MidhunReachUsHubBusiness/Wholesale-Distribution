import { configureStore } from '@reduxjs/toolkit';
import authReducer from '@/features/auth/slice/authSlice';
import settingsReducer from '@/features/business-settings/slice/settingsSlice';
import employeesReducer from '@/features/employees/slice/employeeSlice';
import invitationsReducer from '@/features/invitations/slice/invitationSlice';
import rolesReducer from '@/features/roles/slice/roleSlice';
import superAdminReducer from '@/features/super-admin/slice/superAdminSlice';
import tenantReducer from '@/features/tenants/slice/tenantSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    tenant: tenantReducer,
    employees: employeesReducer,
    invitations: invitationsReducer,
    roles: rolesReducer,
    settings: settingsReducer,
    superAdmin: superAdminReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
