import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PermissionGuard } from '@/app/router/PermissionGuard';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { SuperAdminGuard } from '@/app/router/SuperAdminGuard';
import { TenantGuard } from '@/app/router/TenantGuard';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { AuthLoadingPage } from '@/features/auth/pages/AuthLoadingPage';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { AuthLayout } from '@/layouts/AuthLayout';
import { SuperAdminLayout } from '@/layouts/SuperAdminLayout';
import { TenantSelectionLayout } from '@/layouts/TenantSelectionLayout';
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout';

const LoginPage = React.lazy(() =>
  import('@/features/auth/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = React.lazy(() =>
  import('@/features/auth/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = React.lazy(() =>
  import('@/features/auth/pages/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = React.lazy(() =>
  import('@/features/auth/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const EmailVerificationPage = React.lazy(() =>
  import('@/features/auth/pages/EmailVerificationPage').then((m) => ({
    default: m.EmailVerificationPage,
  })),
);
const UnauthorizedPage = React.lazy(() =>
  import('@/features/auth/pages/UnauthorizedPage').then((m) => ({ default: m.UnauthorizedPage })),
);
const SessionExpiredPage = React.lazy(() =>
  import('@/features/auth/pages/SessionExpiredPage').then((m) => ({
    default: m.SessionExpiredPage,
  })),
);

const BusinessSelectionPage = React.lazy(() =>
  import('@/features/tenants/pages/BusinessSelectionPage').then((m) => ({
    default: m.BusinessSelectionPage,
  })),
);
const CreateBusinessPage = React.lazy(() =>
  import('@/features/tenants/pages/CreateBusinessPage').then((m) => ({
    default: m.CreateBusinessPage,
  })),
);
const JoinBusinessPage = React.lazy(() =>
  import('@/features/tenants/pages/JoinBusinessPage').then((m) => ({
    default: m.JoinBusinessPage,
  })),
);
const DashboardPage = React.lazy(() =>
  import('@/features/tenants/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const BusinessProfilePage = React.lazy(() =>
  import('@/features/tenants/pages/BusinessProfilePage').then((m) => ({
    default: m.BusinessProfilePage,
  })),
);
const BranchesPage = React.lazy(() =>
  import('@/features/tenants/pages/BranchesPage').then((m) => ({ default: m.BranchesPage })),
);

const EmployeesPage = React.lazy(() =>
  import('@/features/employees/pages/EmployeesPage').then((m) => ({ default: m.EmployeesPage })),
);
const InvitationsPage = React.lazy(() =>
  import('@/features/invitations/pages/InvitationsPage').then((m) => ({
    default: m.InvitationsPage,
  })),
);
const RolesPage = React.lazy(() =>
  import('@/features/roles/pages/RolesPage').then((m) => ({ default: m.RolesPage })),
);
const PermissionsPage = React.lazy(() =>
  import('@/features/permissions/pages/PermissionsPage').then((m) => ({
    default: m.PermissionsPage,
  })),
);

const GeneralSettingsPage = React.lazy(() =>
  import('@/features/business-settings/pages/GeneralSettingsPage').then((m) => ({
    default: m.GeneralSettingsPage,
  })),
);
const BusinessInfoSettingsPage = React.lazy(() =>
  import('@/features/business-settings/pages/BusinessInfoSettingsPage').then((m) => ({
    default: m.BusinessInfoSettingsPage,
  })),
);
const RegionalSettingsPage = React.lazy(() =>
  import('@/features/business-settings/pages/RegionalSettingsPage').then((m) => ({
    default: m.RegionalSettingsPage,
  })),
);
const NotificationSettingsPage = React.lazy(() =>
  import('@/features/business-settings/pages/NotificationSettingsPage').then((m) => ({
    default: m.NotificationSettingsPage,
  })),
);
const AccountSettingsPage = React.lazy(() =>
  import('@/features/business-settings/pages/AccountSettingsPage').then((m) => ({
    default: m.AccountSettingsPage,
  })),
);

const ProductsPage = React.lazy(() =>
  import('@/features/products/pages/ProductsPage').then((m) => ({ default: m.ProductsPage })),
);
const ProductFormPage = React.lazy(() =>
  import('@/features/products/pages/ProductFormPage').then((m) => ({ default: m.ProductFormPage })),
);
const ProductDetailPage = React.lazy(() =>
  import('@/features/products/pages/ProductDetailPage').then((m) => ({
    default: m.ProductDetailPage,
  })),
);
const CategoriesPage = React.lazy(() =>
  import('@/features/products/pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage })),
);
const BrandsPage = React.lazy(() =>
  import('@/features/products/pages/BrandsPage').then((m) => ({ default: m.BrandsPage })),
);
const UnitsPage = React.lazy(() =>
  import('@/features/products/pages/UnitsPage').then((m) => ({ default: m.UnitsPage })),
);

const SuppliersPage = React.lazy(() =>
  import('@/features/suppliers/pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage })),
);
const SupplierFormPage = React.lazy(() =>
  import('@/features/suppliers/pages/SupplierFormPage').then((m) => ({
    default: m.SupplierFormPage,
  })),
);
const SupplierDetailPage = React.lazy(() =>
  import('@/features/suppliers/pages/SupplierDetailPage').then((m) => ({
    default: m.SupplierDetailPage,
  })),
);

const CustomersPage = React.lazy(() =>
  import('@/features/customers/pages/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const CustomerFormPage = React.lazy(() =>
  import('@/features/customers/pages/CustomerFormPage').then((m) => ({
    default: m.CustomerFormPage,
  })),
);
const CustomerDetailPage = React.lazy(() =>
  import('@/features/customers/pages/CustomerDetailPage').then((m) => ({
    default: m.CustomerDetailPage,
  })),
);
const CustomerGroupsPage = React.lazy(() =>
  import('@/features/customers/pages/CustomerGroupsPage').then((m) => ({
    default: m.CustomerGroupsPage,
  })),
);

const WarehousesPage = React.lazy(() =>
  import('@/features/warehouses/pages/WarehousesPage').then((m) => ({ default: m.WarehousesPage })),
);
const WarehouseFormPage = React.lazy(() =>
  import('@/features/warehouses/pages/WarehouseFormPage').then((m) => ({
    default: m.WarehouseFormPage,
  })),
);
const WarehouseDetailPage = React.lazy(() =>
  import('@/features/warehouses/pages/WarehouseDetailPage').then((m) => ({
    default: m.WarehouseDetailPage,
  })),
);
const StorageLocationsPage = React.lazy(() =>
  import('@/features/warehouses/pages/StorageLocationsPage').then((m) => ({
    default: m.StorageLocationsPage,
  })),
);

const StockOverviewPage = React.lazy(() =>
  import('@/features/inventory/pages/StockOverviewPage').then((m) => ({
    default: m.StockOverviewPage,
  })),
);
const StockMovementsPage = React.lazy(() =>
  import('@/features/inventory/pages/StockMovementsPage').then((m) => ({
    default: m.StockMovementsPage,
  })),
);
const StockAdjustmentsPage = React.lazy(() =>
  import('@/features/inventory/pages/StockAdjustmentsPage').then((m) => ({
    default: m.StockAdjustmentsPage,
  })),
);
const StockTransfersPage = React.lazy(() =>
  import('@/features/inventory/pages/StockTransfersPage').then((m) => ({
    default: m.StockTransfersPage,
  })),
);
const LowStockPage = React.lazy(() =>
  import('@/features/inventory/pages/LowStockPage').then((m) => ({ default: m.LowStockPage })),
);
const BatchExpiryPage = React.lazy(() =>
  import('@/features/inventory/pages/BatchExpiryPage').then((m) => ({
    default: m.BatchExpiryPage,
  })),
);

const PlatformDashboardPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformDashboardPage').then((m) => ({
    default: m.PlatformDashboardPage,
  })),
);
const PlatformBusinessesPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformBusinessesPage').then((m) => ({
    default: m.PlatformBusinessesPage,
  })),
);
const PlatformBusinessDetailPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformBusinessDetailPage').then((m) => ({
    default: m.PlatformBusinessDetailPage,
  })),
);
const PlatformUsersPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformUsersPage').then((m) => ({
    default: m.PlatformUsersPage,
  })),
);
const PlatformSubscriptionsPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformSubscriptionsPage').then((m) => ({
    default: m.PlatformSubscriptionsPage,
  })),
);
const PlatformSettingsPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformSettingsPage').then((m) => ({
    default: m.PlatformSettingsPage,
  })),
);

const RootEntryRedirect: React.FC = () => {
  const { status, user } = useAuth();
  const { memberships, activeTenantId } = useTenant();

  if (status === 'idle' || status === 'loading') {
    return <AuthLoadingPage />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace />;
  }

  if (user.isPlatformAdmin && memberships.length === 0) {
    return <Navigate to="/admin/dashboard" replace />;
  }

  if (activeTenantId) {
    return <Navigate to="/app/dashboard" replace />;
  }

  return <Navigate to="/businesses" replace />;
};

export const AppRouter: React.FC = () => {
  return (
    <BrowserRouter>
      <React.Suspense fallback={<div className="p-6"><PageSkeleton /></div>}>
        <Routes>
          <Route path="/" element={<RootEntryRedirect />} />

          {/* Public & Authentication Routes */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/verify-email" element={<EmailVerificationPage />} />
          </Route>

          <Route path="/auth/loading" element={<AuthLoadingPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />
          <Route path="/session-expired" element={<SessionExpiredPage />} />

          {/* Authenticated User: Multi-Tenant Selection & Onboarding */}
          <Route element={<ProtectedRoute />}>
            <Route element={<TenantSelectionLayout />}>
              <Route path="/businesses" element={<BusinessSelectionPage />} />
              <Route path="/businesses/new" element={<CreateBusinessPage />} />
              <Route path="/businesses/join" element={<JoinBusinessPage />} />
            </Route>

            {/* Active Business Workspace Routes */}
            <Route path="/app" element={<TenantGuard />}>
              <Route element={<WorkspaceLayout />}>
                <Route index element={<Navigate to="/app/dashboard" replace />} />
                <Route
                  path="dashboard"
                  element={
                    <PermissionGuard anyOf={['business.view']}>
                      <DashboardPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 2: Product Management */}
                <Route
                  path="products"
                  element={
                    <PermissionGuard anyOf={['products.view']}>
                      <ProductsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/new"
                  element={
                    <PermissionGuard anyOf={['products.create']}>
                      <ProductFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/categories"
                  element={
                    <PermissionGuard anyOf={['products.view']}>
                      <CategoriesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/brands"
                  element={
                    <PermissionGuard anyOf={['products.view']}>
                      <BrandsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/units"
                  element={
                    <PermissionGuard anyOf={['products.view']}>
                      <UnitsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/:productId"
                  element={
                    <PermissionGuard anyOf={['products.view']}>
                      <ProductDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="products/:productId/edit"
                  element={
                    <PermissionGuard anyOf={['products.update']}>
                      <ProductFormPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 2: Supplier Management */}
                <Route
                  path="suppliers"
                  element={
                    <PermissionGuard anyOf={['suppliers.view']}>
                      <SuppliersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="suppliers/new"
                  element={
                    <PermissionGuard anyOf={['suppliers.create']}>
                      <SupplierFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="suppliers/:supplierId"
                  element={
                    <PermissionGuard anyOf={['suppliers.view']}>
                      <SupplierDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="suppliers/:supplierId/edit"
                  element={
                    <PermissionGuard anyOf={['suppliers.update']}>
                      <SupplierFormPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 2: Customer Management */}
                <Route
                  path="customers"
                  element={
                    <PermissionGuard anyOf={['customers.view']}>
                      <CustomersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="customers/new"
                  element={
                    <PermissionGuard anyOf={['customers.create']}>
                      <CustomerFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="customers/groups"
                  element={
                    <PermissionGuard anyOf={['customers.view']}>
                      <CustomerGroupsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="customers/:customerId"
                  element={
                    <PermissionGuard anyOf={['customers.view']}>
                      <CustomerDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="customers/:customerId/edit"
                  element={
                    <PermissionGuard anyOf={['customers.update']}>
                      <CustomerFormPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 2: Warehouse Management */}
                <Route
                  path="warehouses"
                  element={
                    <PermissionGuard anyOf={['warehouses.view']}>
                      <WarehousesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="warehouses/new"
                  element={
                    <PermissionGuard anyOf={['warehouses.create']}>
                      <WarehouseFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="warehouses/locations"
                  element={
                    <PermissionGuard anyOf={['warehouses.view']}>
                      <StorageLocationsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="warehouses/:warehouseId"
                  element={
                    <PermissionGuard anyOf={['warehouses.view']}>
                      <WarehouseDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="warehouses/:warehouseId/edit"
                  element={
                    <PermissionGuard anyOf={['warehouses.update']}>
                      <WarehouseFormPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 2: Inventory Management */}
                <Route
                  path="inventory"
                  element={
                    <PermissionGuard anyOf={['inventory.view']}>
                      <StockOverviewPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="inventory/movements"
                  element={
                    <PermissionGuard anyOf={['inventory.view_movements', 'inventory.view']}>
                      <StockMovementsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="inventory/adjustments"
                  element={
                    <PermissionGuard anyOf={['inventory.adjust']}>
                      <StockAdjustmentsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="inventory/transfers"
                  element={
                    <PermissionGuard
                      anyOf={['inventory.transfer', 'inventory.approve_transfer', 'inventory.view']}
                    >
                      <StockTransfersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="inventory/low-stock"
                  element={
                    <PermissionGuard anyOf={['inventory.view']}>
                      <LowStockPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="inventory/batches"
                  element={
                    <PermissionGuard anyOf={['inventory.manage_batches', 'inventory.view']}>
                      <BatchExpiryPage />
                    </PermissionGuard>
                  }
                />

                {/* Business Management */}
                <Route
                  path="business/profile"
                  element={
                    <PermissionGuard anyOf={['business.view']}>
                      <BusinessProfilePage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="business/branches"
                  element={
                    <PermissionGuard anyOf={['branches.view']}>
                      <BranchesPage />
                    </PermissionGuard>
                  }
                />

                {/* Team Management */}
                <Route
                  path="team/employees"
                  element={
                    <PermissionGuard anyOf={['employees.view']}>
                      <EmployeesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="team/invitations"
                  element={
                    <PermissionGuard anyOf={['invitations.view']}>
                      <InvitationsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="team/roles"
                  element={
                    <PermissionGuard anyOf={['roles.view']}>
                      <RolesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="team/permissions"
                  element={
                    <PermissionGuard anyOf={['roles.view']}>
                      <PermissionsPage />
                    </PermissionGuard>
                  }
                />

                {/* Settings */}
                <Route path="settings" element={<Navigate to="/app/settings/general" replace />} />
                <Route
                  path="settings/general"
                  element={
                    <PermissionGuard anyOf={['settings.view']}>
                      <GeneralSettingsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="settings/business-info"
                  element={
                    <PermissionGuard anyOf={['settings.view']}>
                      <BusinessInfoSettingsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="settings/regional"
                  element={
                    <PermissionGuard anyOf={['settings.view']}>
                      <RegionalSettingsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="settings/notifications"
                  element={
                    <PermissionGuard anyOf={['settings.view']}>
                      <NotificationSettingsPage />
                    </PermissionGuard>
                  }
                />
                <Route path="settings/account" element={<AccountSettingsPage />} />
              </Route>
            </Route>

            {/* SaaS Platform Owner / Super Admin Routes (Separated from Tenant Routes) */}
            <Route path="/admin" element={<SuperAdminGuard />}>
              <Route element={<SuperAdminLayout />}>
                <Route index element={<Navigate to="/admin/dashboard" replace />} />
                <Route path="dashboard" element={<PlatformDashboardPage />} />
                <Route path="businesses" element={<PlatformBusinessesPage />} />
                <Route path="businesses/:tenantId" element={<PlatformBusinessDetailPage />} />
                <Route path="users" element={<PlatformUsersPage />} />
                <Route path="subscriptions" element={<PlatformSubscriptionsPage />} />
                <Route path="settings" element={<PlatformSettingsPage />} />
              </Route>
            </Route>
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </React.Suspense>
    </BrowserRouter>
  );
};
