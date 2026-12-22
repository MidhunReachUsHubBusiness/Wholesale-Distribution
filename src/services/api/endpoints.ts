/**
 * Centralized proposed Django REST API endpoint contracts (v1).
 * Notice how tenant-scoped resources sit cleanly under `/tenants/:tenantId/...`.
 */
export const API_ENDPOINTS = {
  auth: {
    login: '/auth/login/',
    register: '/auth/register/',
    logout: '/auth/logout/',
    me: '/auth/me/',
    refresh: '/auth/token/refresh/',
    forgotPassword: '/auth/forgot-password/',
    resetPassword: '/auth/reset-password/',
    verifyEmail: '/auth/verify-email/',
    resendVerification: '/auth/resend-verification/',
    updateProfile: '/auth/profile/',
    changePassword: '/auth/change-password/',
  },
  tenants: {
    list: '/tenants/',
    create: '/tenants/',
    detail: (tenantId: string) => `/tenants/${tenantId}/`,
    update: (tenantId: string) => `/tenants/${tenantId}/`,
    branches: (tenantId: string) => `/tenants/${tenantId}/branches/`,
    branchDetail: (tenantId: string, branchId: string) =>
      `/tenants/${tenantId}/branches/${branchId}/`,
    notifications: (tenantId: string) => `/tenants/${tenantId}/notifications/`,
    markNotificationRead: (tenantId: string, notificationId: string) =>
      `/tenants/${tenantId}/notifications/${notificationId}/read/`,
  },
  invitations: {
    lookup: (code: string) => `/invitations/lookup/${encodeURIComponent(code)}/`,
    accept: (code: string) => `/invitations/${encodeURIComponent(code)}/accept/`,
    reject: (code: string) => `/invitations/${encodeURIComponent(code)}/reject/`,
    tenantList: (tenantId: string) => `/tenants/${tenantId}/invitations/`,
    tenantCreate: (tenantId: string) => `/tenants/${tenantId}/invitations/`,
    tenantRevoke: (tenantId: string, invitationId: string) =>
      `/tenants/${tenantId}/invitations/${invitationId}/revoke/`,
    tenantResend: (tenantId: string, invitationId: string) =>
      `/tenants/${tenantId}/invitations/${invitationId}/resend/`,
  },
  employees: {
    list: (tenantId: string) => `/tenants/${tenantId}/employees/`,
    detail: (tenantId: string, employeeId: string) =>
      `/tenants/${tenantId}/employees/${employeeId}/`,
    update: (tenantId: string, employeeId: string) =>
      `/tenants/${tenantId}/employees/${employeeId}/`,
    toggleStatus: (tenantId: string, employeeId: string) =>
      `/tenants/${tenantId}/employees/${employeeId}/status/`,
  },
  roles: {
    list: (tenantId: string) => `/tenants/${tenantId}/roles/`,
    create: (tenantId: string) => `/tenants/${tenantId}/roles/`,
    detail: (tenantId: string, roleId: string) => `/tenants/${tenantId}/roles/${roleId}/`,
    update: (tenantId: string, roleId: string) => `/tenants/${tenantId}/roles/${roleId}/`,
    duplicate: (tenantId: string, roleId: string) =>
      `/tenants/${tenantId}/roles/${roleId}/duplicate/`,
    delete: (tenantId: string, roleId: string) => `/tenants/${tenantId}/roles/${roleId}/`,
    permissions: (tenantId: string) => `/tenants/${tenantId}/permissions/`,
    rolePermissions: (tenantId: string, roleId: string) =>
      `/tenants/${tenantId}/roles/${roleId}/permissions/`,
  },
  settings: {
    get: (tenantId: string) => `/tenants/${tenantId}/settings/`,
    updateGeneral: (tenantId: string) => `/tenants/${tenantId}/settings/general/`,
    updateAddress: (tenantId: string) => `/tenants/${tenantId}/settings/address/`,
    updateTax: (tenantId: string) => `/tenants/${tenantId}/settings/tax/`,
    updateRegional: (tenantId: string) => `/tenants/${tenantId}/settings/regional/`,
    updateNotifications: (tenantId: string) => `/tenants/${tenantId}/settings/notifications/`,
  },
  superAdmin: {
    metrics: '/platform/metrics/',
    businesses: '/platform/businesses/',
    businessDetail: (tenantId: string) => `/platform/businesses/${tenantId}/`,
    updateBusinessStatus: (tenantId: string) => `/platform/businesses/${tenantId}/status/`,
    users: '/platform/users/',
    subscriptions: '/platform/subscriptions/',
    settings: '/platform/settings/',
  },
} as const;
