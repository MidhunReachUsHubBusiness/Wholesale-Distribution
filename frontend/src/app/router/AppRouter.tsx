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

const PurchaseDashboardPage = React.lazy(() =>
  import('@/features/purchasing/pages/PurchaseDashboardPage').then((m) => ({
    default: m.PurchaseDashboardPage,
  })),
);
const PurchaseRequisitionsPage = React.lazy(() =>
  import('@/features/purchasing/pages/PurchaseRequisitionsPage').then((m) => ({
    default: m.PurchaseRequisitionsPage,
  })),
);
const SupplierQuotationsPage = React.lazy(() =>
  import('@/features/purchasing/pages/SupplierQuotationsPage').then((m) => ({
    default: m.SupplierQuotationsPage,
  })),
);
const PurchaseOrdersPage = React.lazy(() =>
  import('@/features/purchasing/pages/PurchaseOrdersPage').then((m) => ({
    default: m.PurchaseOrdersPage,
  })),
);
const PurchaseOrderFormPage = React.lazy(() =>
  import('@/features/purchasing/pages/PurchaseOrderFormPage').then((m) => ({
    default: m.PurchaseOrderFormPage,
  })),
);
const PurchaseOrderDetailPage = React.lazy(() =>
  import('@/features/purchasing/pages/PurchaseOrderDetailPage').then((m) => ({
    default: m.PurchaseOrderDetailPage,
  })),
);
const GoodsReceivingPage = React.lazy(() =>
  import('@/features/purchasing/pages/GoodsReceivingPage').then((m) => ({
    default: m.GoodsReceivingPage,
  })),
);
const PurchaseBillsPage = React.lazy(() =>
  import('@/features/billing/pages/PurchaseBillsPage').then((m) => ({
    default: m.PurchaseBillsPage,
  })),
);

const SalesDashboardPage = React.lazy(() =>
  import('@/features/sales/pages/SalesDashboardPage').then((m) => ({
    default: m.SalesDashboardPage,
  })),
);
const SalesQuotationsPage = React.lazy(() =>
  import('@/features/sales/pages/SalesQuotationsPage').then((m) => ({
    default: m.SalesQuotationsPage,
  })),
);
const SalesOrdersPage = React.lazy(() =>
  import('@/features/sales/pages/SalesOrdersPage').then((m) => ({
    default: m.SalesOrdersPage,
  })),
);
const SalesOrderFormPage = React.lazy(() =>
  import('@/features/sales/pages/SalesOrderFormPage').then((m) => ({
    default: m.SalesOrderFormPage,
  })),
);
const SalesOrderDetailPage = React.lazy(() =>
  import('@/features/sales/pages/SalesOrderDetailPage').then((m) => ({
    default: m.SalesOrderDetailPage,
  })),
);
const SalesInvoicesPage = React.lazy(() =>
  import('@/features/billing/pages/SalesInvoicesPage').then((m) => ({
    default: m.SalesInvoicesPage,
  })),
);

const FulfilmentDashboardPage = React.lazy(() =>
  import('@/features/fulfilment/pages/FulfilmentDashboardPage').then((m) => ({
    default: m.FulfilmentDashboardPage,
  })),
);
const PickingListsPage = React.lazy(() =>
  import('@/features/fulfilment/pages/PickingListsPage').then((m) => ({
    default: m.PickingListsPage,
  })),
);
const PackingPage = React.lazy(() =>
  import('@/features/fulfilment/pages/PackingPage').then((m) => ({ default: m.PackingPage })),
);
const DispatchPreparationPage = React.lazy(() =>
  import('@/features/fulfilment/pages/DispatchPreparationPage').then((m) => ({
    default: m.DispatchPreparationPage,
  })),
);
const ShipmentsPage = React.lazy(() =>
  import('@/features/fulfilment/pages/ShipmentsPage').then((m) => ({
    default: m.ShipmentsPage,
  })),
);

const SalesReturnsPage = React.lazy(() =>
  import('@/features/returns/pages/SalesReturnsPage').then((m) => ({
    default: m.SalesReturnsPage,
  })),
);
const PurchaseReturnsPage = React.lazy(() =>
  import('@/features/returns/pages/PurchaseReturnsPage').then((m) => ({
    default: m.PurchaseReturnsPage,
  })),
);
const ReturnInspectionsPage = React.lazy(() =>
  import('@/features/returns/pages/ReturnInspectionsPage').then((m) => ({
    default: m.ReturnInspectionsPage,
  })),
);
const ReplacementsPage = React.lazy(() =>
  import('@/features/returns/pages/ReplacementsPage').then((m) => ({
    default: m.ReplacementsPage,
  })),
);
const CreditNotesPage = React.lazy(() =>
  import('@/features/billing/pages/CreditNotesPage').then((m) => ({
    default: m.CreditNotesPage,
  })),
);
const DebitNotesPage = React.lazy(() =>
  import('@/features/billing/pages/DebitNotesPage').then((m) => ({
    default: m.DebitNotesPage,
  })),
);

const FinanceDashboardPage = React.lazy(() =>
  import('@/features/finance/pages/FinanceDashboardPage').then((m) => ({
    default: m.FinanceDashboardPage,
  })),
);
const ChartOfAccountsPage = React.lazy(() =>
  import('@/features/finance/pages/ChartOfAccountsPage').then((m) => ({
    default: m.ChartOfAccountsPage,
  })),
);
const JournalEntriesPage = React.lazy(() =>
  import('@/features/finance/pages/JournalEntriesPage').then((m) => ({
    default: m.JournalEntriesPage,
  })),
);
const JournalDetailPage = React.lazy(() =>
  import('@/features/finance/pages/JournalDetailPage').then((m) => ({
    default: m.JournalDetailPage,
  })),
);
const GeneralLedgerPage = React.lazy(() =>
  import('@/features/finance/pages/GeneralLedgerPage').then((m) => ({
    default: m.GeneralLedgerPage,
  })),
);
const TrialBalancePage = React.lazy(() =>
  import('@/features/finance/pages/TrialBalancePage').then((m) => ({
    default: m.TrialBalancePage,
  })),
);
const FinancialReportsPage = React.lazy(() =>
  import('@/features/finance/pages/FinancialReportsPage').then((m) => ({
    default: m.FinancialReportsPage,
  })),
);
const ReceivablesPayablesPage = React.lazy(() =>
  import('@/features/finance/pages/ReceivablesPayablesPage').then((m) => ({
    default: m.ReceivablesPayablesPage,
  })),
);
const CashAndBankPage = React.lazy(() =>
  import('@/features/finance/pages/CashAndBankPage').then((m) => ({
    default: m.CashAndBankPage,
  })),
);
const ReconciliationPage = React.lazy(() =>
  import('@/features/finance/pages/ReconciliationPage').then((m) => ({
    default: m.ReconciliationPage,
  })),
);
const ExpensesPage = React.lazy(() =>
  import('@/features/finance/pages/ExpensesPage').then((m) => ({
    default: m.ExpensesPage,
  })),
);
const FiscalPeriodsPage = React.lazy(() =>
  import('@/features/finance/pages/FiscalPeriodsPage').then((m) => ({
    default: m.FiscalPeriodsPage,
  })),
);
const GstTaxReportPage = React.lazy(() =>
  import('@/features/finance/pages/GstTaxReportPage').then((m) => ({
    default: m.GstTaxReportPage,
  })),
);

const DeliveriesPage = React.lazy(() =>
  import('@/features/logistics/pages/DeliveriesPage').then((m) => ({
    default: m.DeliveriesPage,
  })),
);
const DeliveryDetailPage = React.lazy(() =>
  import('@/features/logistics/pages/DeliveryDetailPage').then((m) => ({
    default: m.DeliveryDetailPage,
  })),
);
const DeliveryStaffPage = React.lazy(() =>
  import('@/features/logistics/pages/DeliveryStaffPage').then((m) => ({
    default: m.DeliveryStaffPage,
  })),
);
const RoutesTrackingPage = React.lazy(() =>
  import('@/features/logistics/pages/RoutesTrackingPage').then((m) => ({
    default: m.RoutesTrackingPage,
  })),
);
const CommunicationHistoryPage = React.lazy(() =>
  import('@/features/communications/pages/CommunicationHistoryPage').then((m) => ({
    default: m.CommunicationHistoryPage,
  })),
);
const ChannelsProvidersPage = React.lazy(() =>
  import('@/features/communications/pages/ChannelsProvidersPage').then((m) => ({
    default: m.ChannelsProvidersPage,
  })),
);
const AutomationRulesPage = React.lazy(() =>
  import('@/features/automation/pages/AutomationRulesPage').then((m) => ({
    default: m.AutomationRulesPage,
  })),
);
const AutomationExecutionsPage = React.lazy(() =>
  import('@/features/automation/pages/AutomationExecutionsPage').then((m) => ({
    default: m.AutomationExecutionsPage,
  })),
);
const ExecutiveAnalyticsPage = React.lazy(() =>
  import('@/features/analytics/pages/ExecutiveAnalyticsPage').then((m) => ({
    default: m.ExecutiveAnalyticsPage,
  })),
);
const OperationsAnalyticsPage = React.lazy(() =>
  import('@/features/analytics/pages/OperationsAnalyticsPage').then((m) => ({
    default: m.OperationsAnalyticsPage,
  })),
);
const ForecastingReorderPage = React.lazy(() =>
  import('@/features/analytics/pages/ForecastingReorderPage').then((m) => ({
    default: m.ForecastingReorderPage,
  })),
);
const CustomReportsExportsPage = React.lazy(() =>
  import('@/features/analytics/pages/CustomReportsExportsPage').then((m) => ({
    default: m.CustomReportsExportsPage,
  })),
);
const InsightsAssistantPage = React.lazy(() =>
  import('@/features/analytics/pages/InsightsAssistantPage').then((m) => ({
    default: m.InsightsAssistantPage,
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
const PlatformPlansPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformPlansPage').then((m) => ({
    default: m.PlatformPlansPage,
  })),
);
const PlatformTenantUsagePage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformTenantUsagePage').then((m) => ({
    default: m.PlatformTenantUsagePage,
  })),
);
const PlatformIntegrationsPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformIntegrationsPage').then((m) => ({
    default: m.PlatformIntegrationsPage,
  })),
);
const PlatformAuditLogsPage = React.lazy(() =>
  import('@/features/super-admin/pages/PlatformAuditLogsPage').then((m) => ({
    default: m.PlatformAuditLogsPage,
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
    return <Navigate to="/platform/dashboard" replace />;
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

                {/* Phase 3: Purchasing Management */}
                <Route
                  path="purchasing"
                  element={
                    <PermissionGuard anyOf={['purchases.view']}>
                      <PurchaseDashboardPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/requisitions"
                  element={
                    <PermissionGuard anyOf={['purchases.view', 'purchases.create_requisition']}>
                      <PurchaseRequisitionsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/quotations"
                  element={
                    <PermissionGuard anyOf={['purchases.view', 'purchases.manage_quotations']}>
                      <SupplierQuotationsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/orders"
                  element={
                    <PermissionGuard anyOf={['purchases.view', 'purchases.create_order']}>
                      <PurchaseOrdersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/orders/new"
                  element={
                    <PermissionGuard anyOf={['purchases.create_order']}>
                      <PurchaseOrderFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/orders/:orderId"
                  element={
                    <PermissionGuard anyOf={['purchases.view']}>
                      <PurchaseOrderDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/orders/:orderId/edit"
                  element={
                    <PermissionGuard anyOf={['purchases.create_order']}>
                      <PurchaseOrderFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/grn"
                  element={
                    <PermissionGuard anyOf={['purchases.view', 'purchases.receive_goods']}>
                      <GoodsReceivingPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="purchasing/bills"
                  element={
                    <PermissionGuard anyOf={['purchases.view', 'purchases.manage_bills']}>
                      <PurchaseBillsPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 3: Sales & Billing */}
                <Route
                  path="sales"
                  element={
                    <PermissionGuard anyOf={['sales.view']}>
                      <SalesDashboardPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="sales/quotations"
                  element={
                    <PermissionGuard anyOf={['sales.view', 'sales.create_quotation']}>
                      <SalesQuotationsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="sales/orders"
                  element={
                    <PermissionGuard anyOf={['sales.view', 'sales.create_order']}>
                      <SalesOrdersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="sales/orders/new"
                  element={
                    <PermissionGuard anyOf={['sales.create_order']}>
                      <SalesOrderFormPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="sales/orders/:orderId"
                  element={
                    <PermissionGuard anyOf={['sales.view']}>
                      <SalesOrderDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="sales/invoices"
                  element={
                    <PermissionGuard anyOf={['sales.view', 'sales.manage_invoices', 'sales.record_payments']}>
                      <SalesInvoicesPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 3: Order Fulfilment */}
                <Route
                  path="fulfilment"
                  element={
                    <PermissionGuard anyOf={['fulfilment.view']}>
                      <FulfilmentDashboardPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="fulfilment/picking"
                  element={
                    <PermissionGuard
                      anyOf={['fulfilment.view', 'fulfilment.assign_picking', 'fulfilment.perform_picking']}
                    >
                      <PickingListsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="fulfilment/packing"
                  element={
                    <PermissionGuard anyOf={['fulfilment.view', 'fulfilment.manage_packing']}>
                      <PackingPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="fulfilment/dispatch"
                  element={
                    <PermissionGuard anyOf={['fulfilment.view', 'fulfilment.prepare_dispatch']}>
                      <DispatchPreparationPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="fulfilment/shipments"
                  element={
                    <PermissionGuard anyOf={['fulfilment.view', 'fulfilment.dispatch_orders']}>
                      <ShipmentsPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 3: Returns & Adjustments */}
                <Route
                  path="returns/sales"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.create']}>
                      <SalesReturnsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="returns/purchases"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.create']}>
                      <PurchaseReturnsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="returns/inspections"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.inspect', 'returns.process']}>
                      <ReturnInspectionsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="returns/replacements"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.manage_replacements']}>
                      <ReplacementsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="returns/credit-notes"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.process']}>
                      <CreditNotesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="returns/debit-notes"
                  element={
                    <PermissionGuard anyOf={['returns.view', 'returns.process']}>
                      <DebitNotesPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 4: Finance & Accounting */}
                <Route
                  path="finance"
                  element={
                    <PermissionGuard anyOf={['finance.view']}>
                      <FinanceDashboardPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/accounts"
                  element={
                    <PermissionGuard anyOf={['finance.view', 'finance.manage_accounts']}>
                      <ChartOfAccountsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/journals"
                  element={
                    <PermissionGuard anyOf={['finance.view_journals', 'finance.create_journal']}>
                      <JournalEntriesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/journals/:journalId"
                  element={
                    <PermissionGuard anyOf={['finance.view_journals', 'finance.view', 'finance.view_reports']}>
                      <JournalDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/ledger"
                  element={
                    <PermissionGuard anyOf={['finance.view_journals', 'finance.view_reports']}>
                      <GeneralLedgerPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/trial-balance"
                  element={
                    <PermissionGuard anyOf={['finance.view_reports']}>
                      <TrialBalancePage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/statements"
                  element={
                    <PermissionGuard anyOf={['finance.view_reports']}>
                      <FinancialReportsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/cash-flow"
                  element={
                    <PermissionGuard anyOf={['finance.view_reports']}>
                      <FinancialReportsPage defaultTab="cashflow" />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/subledgers"
                  element={
                    <PermissionGuard anyOf={['finance.view_subledgers']}>
                      <ReceivablesPayablesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/collections"
                  element={
                    <PermissionGuard
                      anyOf={[
                        'finance.view_subledgers',
                        'sales.record_payments',
                        'purchases.record_payments',
                        'finance.view',
                      ]}
                    >
                      <ReceivablesPayablesPage defaultTab="payments" />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/banking"
                  element={
                    <PermissionGuard anyOf={['finance.manage_bank_accounts', 'finance.view']}>
                      <CashAndBankPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/reconciliation"
                  element={
                    <PermissionGuard anyOf={['finance.reconcile']}>
                      <ReconciliationPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/expenses"
                  element={
                    <PermissionGuard anyOf={['finance.view_expenses', 'finance.manage_expenses']}>
                      <ExpensesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/periods"
                  element={
                    <PermissionGuard anyOf={['finance.view_periods', 'finance.manage_periods']}>
                      <FiscalPeriodsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="finance/tax"
                  element={
                    <PermissionGuard anyOf={['finance.view_tax_reports']}>
                      <GstTaxReportPage />
                    </PermissionGuard>
                  }
                />

                {/* Phase 5: Logistics, Communications & Automation */}
                <Route
                  path="logistics/deliveries"
                  element={
                    <PermissionGuard anyOf={['logistics.view', 'logistics.update_delivery']}>
                      <DeliveriesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="logistics/deliveries/:deliveryId"
                  element={
                    <PermissionGuard anyOf={['logistics.view', 'logistics.update_delivery']}>
                      <DeliveryDetailPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="logistics/drivers"
                  element={
                    <PermissionGuard anyOf={['logistics.view', 'logistics.assign_driver']}>
                      <DeliveryStaffPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="logistics/routes"
                  element={
                    <PermissionGuard anyOf={['logistics.view', 'logistics.manage_routes']}>
                      <RoutesTrackingPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="communications/history"
                  element={
                    <PermissionGuard anyOf={['communications.view', 'communications.send']}>
                      <CommunicationHistoryPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="communications/channels"
                  element={
                    <PermissionGuard anyOf={['communications.view', 'communications.manage_providers']}>
                      <ChannelsProvidersPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="automation/rules"
                  element={
                    <PermissionGuard anyOf={['automation.view', 'automation.manage_rules']}>
                      <AutomationRulesPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="automation/executions"
                  element={
                    <PermissionGuard anyOf={['automation.view', 'automation.retry_execution']}>
                      <AutomationExecutionsPage />
                    </PermissionGuard>
                  }
                />

                {/* Intelligence & Analytics (Phase 6) */}
                <Route path="analytics" element={<Navigate to="/app/analytics/executive" replace />} />
                <Route
                  path="analytics/executive"
                  element={
                    <PermissionGuard anyOf={['analytics.view_executive']}>
                      <ExecutiveAnalyticsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="analytics/operations"
                  element={
                    <PermissionGuard anyOf={['analytics.view_executive']}>
                      <OperationsAnalyticsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="analytics/forecasting"
                  element={
                    <PermissionGuard anyOf={['analytics.view_forecasting']}>
                      <ForecastingReorderPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="analytics/reports"
                  element={
                    <PermissionGuard anyOf={['analytics.build_reports', 'analytics.export_reports']}>
                      <CustomReportsExportsPage />
                    </PermissionGuard>
                  }
                />
                <Route
                  path="analytics/insights"
                  element={
                    <PermissionGuard anyOf={['analytics.view_insights', 'analytics.view_executive']}>
                      <InsightsAssistantPage />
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
            <Route path="/platform" element={<SuperAdminGuard />}>
              <Route element={<SuperAdminLayout />}>
                <Route index element={<Navigate to="/platform/dashboard" replace />} />
                <Route path="dashboard" element={<PlatformDashboardPage />} />
                <Route path="businesses" element={<PlatformBusinessesPage />} />
                <Route path="businesses/:tenantId" element={<PlatformBusinessDetailPage />} />
                <Route path="users" element={<PlatformUsersPage />} />
                <Route path="subscriptions" element={<PlatformSubscriptionsPage />} />
                <Route path="plans" element={<PlatformPlansPage />} />
                <Route path="usage" element={<PlatformTenantUsagePage />} />
                <Route path="integrations" element={<PlatformIntegrationsPage />} />
                <Route path="audit-logs" element={<PlatformAuditLogsPage />} />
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
