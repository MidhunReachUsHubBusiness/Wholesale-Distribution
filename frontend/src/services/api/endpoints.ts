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
    avatar: '/auth/avatar/',
  },
  files: {
    upload: (tenantId: string) => `/tenants/${tenantId}/files/upload/`,
    signUpload: (tenantId: string) => `/tenants/${tenantId}/files/sign-upload/`,
    verify: (tenantId: string, fileId: string) => `/tenants/${tenantId}/files/${fileId}/verify/`,
    downloadUrl: (tenantId: string, fileId: string) => `/tenants/${tenantId}/files/${fileId}/download-url/`,
    detail: (tenantId: string, fileId: string) => `/tenants/${tenantId}/files/${fileId}/`,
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
  purchasing: {
    dashboard: (tenantId: string) => `/tenants/${tenantId}/purchasing/dashboard/`,
    requisitions: (tenantId: string) => `/tenants/${tenantId}/purchasing/requisitions/`,
    requisitionDetail: (tenantId: string, requisitionId: string) =>
      `/tenants/${tenantId}/purchasing/requisitions/${requisitionId}/`,
    requisitionAction: (tenantId: string, requisitionId: string, action: string) =>
      `/tenants/${tenantId}/purchasing/requisitions/${requisitionId}/${action}/`,
    quotations: (tenantId: string) => `/tenants/${tenantId}/purchasing/quotations/`,
    quotationDetail: (tenantId: string, quotationId: string) =>
      `/tenants/${tenantId}/purchasing/quotations/${quotationId}/`,
    quotationAction: (tenantId: string, quotationId: string, action: string) =>
      `/tenants/${tenantId}/purchasing/quotations/${quotationId}/${action}/`,
    orders: (tenantId: string) => `/tenants/${tenantId}/purchasing/orders/`,
    orderDetail: (tenantId: string, orderId: string) =>
      `/tenants/${tenantId}/purchasing/orders/${orderId}/`,
    orderAction: (tenantId: string, orderId: string, action: string) =>
      `/tenants/${tenantId}/purchasing/orders/${orderId}/${action}/`,
    grns: (tenantId: string) => `/tenants/${tenantId}/purchasing/grns/`,
    grnDetail: (tenantId: string, grnId: string) =>
      `/tenants/${tenantId}/purchasing/grns/${grnId}/`,
    bills: (tenantId: string) => `/tenants/${tenantId}/purchasing/bills/`,
    billDetail: (tenantId: string, billId: string) =>
      `/tenants/${tenantId}/purchasing/bills/${billId}/`,
    billAction: (tenantId: string, billId: string, action: string) =>
      `/tenants/${tenantId}/purchasing/bills/${billId}/${action}/`,
    billPayments: (tenantId: string, billId: string) =>
      `/tenants/${tenantId}/purchasing/bills/${billId}/payments/`,
  },
  sales: {
    dashboard: (tenantId: string) => `/tenants/${tenantId}/sales/dashboard/`,
    quotations: (tenantId: string) => `/tenants/${tenantId}/sales/quotations/`,
    quotationDetail: (tenantId: string, quotationId: string) =>
      `/tenants/${tenantId}/sales/quotations/${quotationId}/`,
    quotationAction: (tenantId: string, quotationId: string, action: string) =>
      `/tenants/${tenantId}/sales/quotations/${quotationId}/${action}/`,
    orders: (tenantId: string) => `/tenants/${tenantId}/sales/orders/`,
    orderDetail: (tenantId: string, orderId: string) =>
      `/tenants/${tenantId}/sales/orders/${orderId}/`,
    orderAction: (tenantId: string, orderId: string, action: string) =>
      `/tenants/${tenantId}/sales/orders/${orderId}/${action}/`,
  },
  fulfilment: {
    dashboard: (tenantId: string) => `/tenants/${tenantId}/fulfilment/dashboard/`,
    pickingLists: (tenantId: string) => `/tenants/${tenantId}/fulfilment/picking/`,
    pickingDetail: (tenantId: string, pickingId: string) =>
      `/tenants/${tenantId}/fulfilment/picking/${pickingId}/`,
    pickingAction: (tenantId: string, pickingId: string, action: string) =>
      `/tenants/${tenantId}/fulfilment/picking/${pickingId}/${action}/`,
    packingRecords: (tenantId: string) => `/tenants/${tenantId}/fulfilment/packing/`,
    packingDetail: (tenantId: string, packingId: string) =>
      `/tenants/${tenantId}/fulfilment/packing/${packingId}/`,
    packingAction: (tenantId: string, packingId: string, action: string) =>
      `/tenants/${tenantId}/fulfilment/packing/${packingId}/${action}/`,
    dispatches: (tenantId: string) => `/tenants/${tenantId}/fulfilment/dispatches/`,
    dispatchDetail: (tenantId: string, dispatchId: string) =>
      `/tenants/${tenantId}/fulfilment/dispatches/${dispatchId}/`,
    dispatchAction: (tenantId: string, dispatchId: string, action: string) =>
      `/tenants/${tenantId}/fulfilment/dispatches/${dispatchId}/${action}/`,
  },
  billing: {
    invoices: (tenantId: string) => `/tenants/${tenantId}/billing/invoices/`,
    invoiceDetail: (tenantId: string, invoiceId: string) =>
      `/tenants/${tenantId}/billing/invoices/${invoiceId}/`,
    invoiceAction: (tenantId: string, invoiceId: string, action: string) =>
      `/tenants/${tenantId}/billing/invoices/${invoiceId}/${action}/`,
    payments: (tenantId: string) => `/tenants/${tenantId}/billing/payments/`,
    creditNotes: (tenantId: string) => `/tenants/${tenantId}/billing/credit-notes/`,
    debitNotes: (tenantId: string) => `/tenants/${tenantId}/billing/debit-notes/`,
  },
  returns: {
    salesReturns: (tenantId: string) => `/tenants/${tenantId}/returns/sales/`,
    salesReturnDetail: (tenantId: string, returnId: string) =>
      `/tenants/${tenantId}/returns/sales/${returnId}/`,
    salesReturnAction: (tenantId: string, returnId: string, action: string) =>
      `/tenants/${tenantId}/returns/sales/${returnId}/${action}/`,
    purchaseReturns: (tenantId: string) => `/tenants/${tenantId}/returns/purchases/`,
    purchaseReturnDetail: (tenantId: string, returnId: string) =>
      `/tenants/${tenantId}/returns/purchases/${returnId}/`,
    purchaseReturnAction: (tenantId: string, returnId: string, action: string) =>
      `/tenants/${tenantId}/returns/purchases/${returnId}/${action}/`,
    replacements: (tenantId: string) => `/tenants/${tenantId}/returns/replacements/`,
    replacementAction: (tenantId: string, replacementId: string, action: string) =>
      `/tenants/${tenantId}/returns/replacements/${replacementId}/${action}/`,
  },
  superAdmin: {
    metrics: '/platform/metrics/',
    businesses: '/platform/businesses/',
    businessDetail: (tenantId: string) => `/platform/businesses/${tenantId}/`,
    updateBusinessStatus: (tenantId: string) => `/platform/businesses/${tenantId}/status/`,
    users: '/platform/users/',
    subscriptions: '/platform/subscriptions/',
    plans: '/platform/plans/',
    planDetail: (planId: string) => `/platform/plans/${planId}/`,
    tenantSubscriptions: '/platform/subscriptions/tenants/',
    tenantSubscriptionDetail: (tenantId: string) => `/platform/subscriptions/tenants/${tenantId}/`,
    usage: '/platform/usage/',
    integrations: '/platform/integrations/',
    integrationDetail: (key: string) => `/platform/integrations/${key}/`,
    auditLogs: '/platform/audit-logs/',
    settings: '/platform/settings/',
  },
  finance: {
    dashboard: (tenantId: string) => `/tenants/${tenantId}/finance/dashboard/`,
    accounts: (tenantId: string) => `/tenants/${tenantId}/finance/accounts/`,
    accountDetail: (tenantId: string, accountId: string) =>
      `/tenants/${tenantId}/finance/accounts/${accountId}/`,
    periods: (tenantId: string) => `/tenants/${tenantId}/finance/periods/`,
    periodAction: (tenantId: string, periodId: string, action: string) =>
      `/tenants/${tenantId}/finance/periods/${periodId}/${action}/`,
    journals: (tenantId: string) => `/tenants/${tenantId}/finance/journals/`,
    journalDetail: (tenantId: string, journalId: string) =>
      `/tenants/${tenantId}/finance/journals/${journalId}/`,
    journalAction: (tenantId: string, journalId: string, action: string) =>
      `/tenants/${tenantId}/finance/journals/${journalId}/${action}/`,
    generalLedger: (tenantId: string) => `/tenants/${tenantId}/finance/reports/general-ledger/`,
    trialBalance: (tenantId: string) => `/tenants/${tenantId}/finance/reports/trial-balance/`,
    statements: (tenantId: string) => `/tenants/${tenantId}/finance/reports/statements/`,
    cashFlowStatement: (tenantId: string) => `/tenants/${tenantId}/finance/reports/cash-flow/`,
    subledgers: (tenantId: string) => `/tenants/${tenantId}/finance/subledgers/`,
    bankAccounts: (tenantId: string) => `/tenants/${tenantId}/finance/bank-accounts/`,
    bankAccountDetail: (tenantId: string, accountId: string) =>
      `/tenants/${tenantId}/finance/bank-accounts/${accountId}/`,
    statementLines: (tenantId: string) => `/tenants/${tenantId}/finance/reconciliation/lines/`,
    reconcileAction: (tenantId: string, lineId: string, action: string) =>
      `/tenants/${tenantId}/finance/reconciliation/lines/${lineId}/${action}/`,
    expenses: (tenantId: string) => `/tenants/${tenantId}/finance/expenses/`,
    expenseAction: (tenantId: string, expenseId: string, action: string) =>
      `/tenants/${tenantId}/finance/expenses/${expenseId}/${action}/`,
    taxSummary: (tenantId: string) => `/tenants/${tenantId}/finance/tax/gst-summary/`,
  },
  logistics: {
    deliveries: (tenantId: string) => `/tenants/${tenantId}/logistics/deliveries/`,
    deliveryDetail: (tenantId: string, deliveryId: string) =>
      `/tenants/${tenantId}/logistics/deliveries/${deliveryId}/`,
    deliveryAction: (tenantId: string, deliveryId: string, action: string) =>
      `/tenants/${tenantId}/logistics/deliveries/${deliveryId}/${action}/`,
    routes: (tenantId: string) => `/tenants/${tenantId}/logistics/routes/`,
    routeDetail: (tenantId: string, routeId: string) =>
      `/tenants/${tenantId}/logistics/routes/${routeId}/`,
    routeAction: (tenantId: string, routeId: string, action: string) =>
      `/tenants/${tenantId}/logistics/routes/${routeId}/${action}/`,
    drivers: (tenantId: string) => `/tenants/${tenantId}/logistics/drivers/`,
    tracking: (tenantId: string, trackingRef: string) =>
      `/tenants/${tenantId}/logistics/tracking/${trackingRef}/`,
  },
  communications: {
    history: (tenantId: string) => `/tenants/${tenantId}/communications/history/`,
    send: (tenantId: string) => `/tenants/${tenantId}/communications/send/`,
    providers: (tenantId: string) => `/tenants/${tenantId}/communications/providers/`,
    providerDetail: (tenantId: string, channel: string) =>
      `/tenants/${tenantId}/communications/providers/${channel}/`,
    consents: (tenantId: string) => `/tenants/${tenantId}/communications/consents/`,
    followUpTasks: (tenantId: string) => `/tenants/${tenantId}/communications/follow-ups/`,
    followUpAction: (tenantId: string, taskId: string, action: string) =>
      `/tenants/${tenantId}/communications/follow-ups/${taskId}/${action}/`,
  },
  automation: {
    rules: (tenantId: string) => `/tenants/${tenantId}/automation/rules/`,
    ruleDetail: (tenantId: string, ruleId: string) =>
      `/tenants/${tenantId}/automation/rules/${ruleId}/`,
    ruleAction: (tenantId: string, ruleId: string, action: string) =>
      `/tenants/${tenantId}/automation/rules/${ruleId}/${action}/`,
    executions: (tenantId: string) => `/tenants/${tenantId}/automation/executions/`,
    executionAction: (tenantId: string, executionId: string, action: string) =>
      `/tenants/${tenantId}/automation/executions/${executionId}/${action}/`,
    events: (tenantId: string) => `/tenants/${tenantId}/automation/events/`,
    runScheduled: (tenantId: string) => `/tenants/${tenantId}/automation/schedules/run/`,
  },
  analytics: {
    executive: (tenantId: string) => `/tenants/${tenantId}/analytics/executive/`,
    operations: (tenantId: string) => `/tenants/${tenantId}/analytics/operations/`,
    forecasting: (tenantId: string) => `/tenants/${tenantId}/analytics/forecasting/`,
    reportCatalog: (tenantId: string) => `/tenants/${tenantId}/analytics/reports/catalog/`,
    runReport: (tenantId: string) => `/tenants/${tenantId}/analytics/reports/run/`,
    exportReport: (tenantId: string) => `/tenants/${tenantId}/analytics/reports/export/`,
    exportHistory: (tenantId: string) => `/tenants/${tenantId}/analytics/exports/`,
    scheduledReports: (tenantId: string) => `/tenants/${tenantId}/analytics/scheduled-reports/`,
    scheduledReportAction: (tenantId: string, scheduleId: string, action: string) =>
      `/tenants/${tenantId}/analytics/scheduled-reports/${scheduleId}/${action}/`,
    insights: (tenantId: string) => `/tenants/${tenantId}/analytics/insights/`,
  },
} as const;
