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
  products: {
    list: (tenantId: string) => `/tenants/${tenantId}/products/`,
    create: (tenantId: string) => `/tenants/${tenantId}/products/`,
    detail: (tenantId: string, productId: string) => `/tenants/${tenantId}/products/${productId}/`,
    update: (tenantId: string, productId: string) => `/tenants/${tenantId}/products/${productId}/`,
    remove: (tenantId: string, productId: string) => `/tenants/${tenantId}/products/${productId}/`,
    bulkStatus: (tenantId: string) => `/tenants/${tenantId}/products/bulk-status/`,
    suppliers: (tenantId: string, productId: string) =>
      `/tenants/${tenantId}/products/${productId}/suppliers/`,
    activity: (tenantId: string, productId: string) =>
      `/tenants/${tenantId}/products/${productId}/activity/`,
    categories: (tenantId: string) => `/tenants/${tenantId}/categories/`,
    categoryDetail: (tenantId: string, categoryId: string) =>
      `/tenants/${tenantId}/categories/${categoryId}/`,
    brands: (tenantId: string) => `/tenants/${tenantId}/brands/`,
    brandDetail: (tenantId: string, brandId: string) => `/tenants/${tenantId}/brands/${brandId}/`,
    units: (tenantId: string) => `/tenants/${tenantId}/units/`,
    unitDetail: (tenantId: string, unitId: string) => `/tenants/${tenantId}/units/${unitId}/`,
  },
  suppliers: {
    list: (tenantId: string) => `/tenants/${tenantId}/suppliers/`,
    create: (tenantId: string) => `/tenants/${tenantId}/suppliers/`,
    detail: (tenantId: string, supplierId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/`,
    update: (tenantId: string, supplierId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/`,
    remove: (tenantId: string, supplierId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/`,
    products: (tenantId: string, supplierId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/products/`,
    associateProduct: (tenantId: string, supplierId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/products/`,
    removeProductLink: (tenantId: string, supplierId: string, linkId: string) =>
      `/tenants/${tenantId}/suppliers/${supplierId}/products/${linkId}/`,
  },
  customers: {
    list: (tenantId: string) => `/tenants/${tenantId}/customers/`,
    create: (tenantId: string) => `/tenants/${tenantId}/customers/`,
    detail: (tenantId: string, customerId: string) =>
      `/tenants/${tenantId}/customers/${customerId}/`,
    update: (tenantId: string, customerId: string) =>
      `/tenants/${tenantId}/customers/${customerId}/`,
    remove: (tenantId: string, customerId: string) =>
      `/tenants/${tenantId}/customers/${customerId}/`,
    groups: (tenantId: string) => `/tenants/${tenantId}/customer-groups/`,
    groupDetail: (tenantId: string, groupId: string) =>
      `/tenants/${tenantId}/customer-groups/${groupId}/`,
  },
  warehouses: {
    list: (tenantId: string) => `/tenants/${tenantId}/warehouses/`,
    create: (tenantId: string) => `/tenants/${tenantId}/warehouses/`,
    detail: (tenantId: string, warehouseId: string) =>
      `/tenants/${tenantId}/warehouses/${warehouseId}/`,
    update: (tenantId: string, warehouseId: string) =>
      `/tenants/${tenantId}/warehouses/${warehouseId}/`,
    remove: (tenantId: string, warehouseId: string) =>
      `/tenants/${tenantId}/warehouses/${warehouseId}/`,
    locations: (tenantId: string) => `/tenants/${tenantId}/storage-locations/`,
    locationDetail: (tenantId: string, locationId: string) =>
      `/tenants/${tenantId}/storage-locations/${locationId}/`,
  },
  inventory: {
    overview: (tenantId: string) => `/tenants/${tenantId}/inventory/`,
    byProduct: (tenantId: string, productId: string) =>
      `/tenants/${tenantId}/inventory/products/${productId}/`,
    byWarehouse: (tenantId: string, warehouseId: string) =>
      `/tenants/${tenantId}/inventory/warehouses/${warehouseId}/`,
    movements: (tenantId: string) => `/tenants/${tenantId}/inventory/movements/`,
    adjustments: (tenantId: string) => `/tenants/${tenantId}/inventory/adjustments/`,
    transfers: (tenantId: string) => `/tenants/${tenantId}/inventory/transfers/`,
    transferStatus: (tenantId: string, transferId: string) =>
      `/tenants/${tenantId}/inventory/transfers/${transferId}/status/`,
    lowStock: (tenantId: string) => `/tenants/${tenantId}/inventory/low-stock/`,
    requisitions: (tenantId: string) => `/tenants/${tenantId}/inventory/requisitions/`,
    batches: (tenantId: string) => `/tenants/${tenantId}/inventory/batches/`,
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
