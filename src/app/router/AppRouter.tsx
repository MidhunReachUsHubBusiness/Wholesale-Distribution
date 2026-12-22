import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PermissionGuard } from '@/app/router/PermissionGuard';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { SuperAdminGuard } from '@/app/router/SuperAdminGuard';
import { TenantGuard } from '@/app/router/TenantGuard';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { AuthLoadingPage } from '@/features/auth/pages/AuthLoadingPage';
import { EmailVerificationPage } from '@/features/auth/pages/EmailVerificationPage';
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage';
import { SessionExpiredPage } from '@/features/auth/pages/SessionExpiredPage';
import { UnauthorizedPage } from '@/features/auth/pages/UnauthorizedPage';
import { AccountSettingsPage } from '@/features/business-settings/pages/AccountSettingsPage';
import { BusinessInfoSettingsPage } from '@/features/business-settings/pages/BusinessInfoSettingsPage';
import { GeneralSettingsPage } from '@/features/business-settings/pages/GeneralSettingsPage';
import { NotificationSettingsPage } from '@/features/business-settings/pages/NotificationSettingsPage';
import { RegionalSettingsPage } from '@/features/business-settings/pages/RegionalSettingsPage';
import { EmployeesPage } from '@/features/employees/pages/EmployeesPage';
import { InvitationsPage } from '@/features/invitations/pages/InvitationsPage';
import { PermissionsPage } from '@/features/permissions/pages/PermissionsPage';
import { RolesPage } from '@/features/roles/pages/RolesPage';
import { PlatformBusinessDetailPage } from '@/features/super-admin/pages/PlatformBusinessDetailPage';
import { PlatformBusinessesPage } from '@/features/super-admin/pages/PlatformBusinessesPage';
import { PlatformDashboardPage } from '@/features/super-admin/pages/PlatformDashboardPage';
import { PlatformSettingsPage } from '@/features/super-admin/pages/PlatformSettingsPage';
import { PlatformSubscriptionsPage } from '@/features/super-admin/pages/PlatformSubscriptionsPage';
import { PlatformUsersPage } from '@/features/super-admin/pages/PlatformUsersPage';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { BranchesPage } from '@/features/tenants/pages/BranchesPage';
import { BusinessProfilePage } from '@/features/tenants/pages/BusinessProfilePage';
import { BusinessSelectionPage } from '@/features/tenants/pages/BusinessSelectionPage';
import { CreateBusinessPage } from '@/features/tenants/pages/CreateBusinessPage';
import { DashboardPage } from '@/features/tenants/pages/DashboardPage';
import { JoinBusinessPage } from '@/features/tenants/pages/JoinBusinessPage';
import { AuthLayout } from '@/layouts/AuthLayout';
import { SuperAdminLayout } from '@/layouts/SuperAdminLayout';
import { TenantSelectionLayout } from '@/layouts/TenantSelectionLayout';
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout';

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
    </BrowserRouter>
  );
};
