# Backend Implementation Master Plan — Vantix Wholesale OS

> **Audit Basis:** Full repository inspection across `frontend/src/` (Phases 1–6), `frontend/docs/API_INTEGRATION.md`, `frontend/docs/backend-integration-readiness.md`, and `server/` (Django 6.1.4 + DRF + SimpleJWT + Supabase PostgreSQL 17.12 + Supabase Storage SDK `supabase==2.34.3`).

---

## 1. Environment & Database Readiness Gate (Verified)

| Check | Status | Verified Detail |
|---|---|---|
| **Supabase PostgreSQL (`server/.env`)** | **CONNECTED** | `PostgreSQL 17.12` via Supavisor Session Pooler (`aws-1-eu-west-2.pooler.supabase.com:5432`, `sslmode=require`, client TLS `TLSv1.3`). Zero SQLite fallback. |
| **Supabase Storage (`server/.env`)** | **CONNECTED** | `GET /storage/v1/bucket -> HTTP/2 200 OK` using `SUPABASE_URL` + `SUPABASE_SECRET_KEY` (via `SUPABASE_SERVICE_ROLE_KEY` fallback in `server/config/settings/base.py`). |
| **Storage Buckets (`business-private`, `business-public`)** | **ACTION NEEDED** | Remote `list_buckets()` currently returns `[]`; buckets must be provisioned in Supabase Storage before live file upload integration tests. |
| **Initial Migrations (`accounts`, `core`, `rbac`, `tenancy`)** | **APPLIED** | 36 migrations applied cleanly on live Supabase `postgres` DB (`22` tables, custom `AUTH_USER_MODEL='accounts.User'`). |
| **Automated Test Baseline (`Task 03.2`)** | **23/23 PASSING** | `manage.py test tests --keepdb -v 2` passed (`AuthFlowDatabaseTests` × 3, `TenancyAndRbacDatabaseTests` × 3, `FoundationConfigTests` × 10, `SupabaseStorageUnitTests` × 7); OpenAPI `spectacular --validate --fail-on-warn` exited `0`. |
| **Git Exclusion & Secret Hygiene** | **VERIFIED** | `git check-ignore` ignores `server/.env` & `frontend/.env`; zero hardcoded secrets in `server/` or `frontend/src/`; non-placeholder `DJANGO_SECRET_KEY` configured. |

---

## 2. Reusable Existing Backend Infrastructure (`server/`)

- **Configuration & Transport (`server/config/settings/base.py`)**:
  - `CamelCaseJSONRenderer` + `CamelCaseJSONParser` with `'no_underscore_before_number': True` (note: multi-digit field names like `days1_to_30` must avoid `_<digit>` so DRF outputs `days1To30` cleanly).
  - Global `DEFAULT_PAGINATION_CLASS = 'shared.utilities.pagination.StandardResultsSetPagination'` emitting `{ items, total, page, pageSize, totalPages }` (reads `?page=&pageSize=`). **Important:** Any view returning an unwrapped array `T[]` instead of `PaginatedResponse<T>` must inherit plain `APIView` (or set `pagination_class = None`).
  - `COERCE_DECIMAL_TO_STRING = True`, `DATETIME_FORMAT = 'iso-8601'`, `custom_exception_handler` emitting `{ code, message, fieldErrors? }` matching `frontend/src/services/api/httpClient.ts`.
  - `drf-spectacular` with `CookieOrHeaderJWTAuthenticationScheme` (`jwtBearerAuth`, `jwtCookieAuth`) and `postprocess_schema_enums`.
  - Celery/Redis configuration (`REDIS_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`) ready for background tasks.
- **Auth & Cookies (`server/apps/accounts/`)**:
  - Email-first `User` (`UUID` PK, `email_verified`, `is_platform_admin`, `status`), `EmailVerificationCode`, `PasswordResetToken`.
  - Dual strategy (`CookieOrHeaderJWTAuthentication`: HttpOnly cookies + `_enforce_csrf` on unsafe methods, plus optional in-memory `accessToken` Bearer support), refresh token rotation + blacklisting, and `revoke_all_user_refresh_tokens`.
- **Tenancy & RBAC (`server/apps/tenancy/`, `server/apps/rbac/`, `server/shared/permissions/base.py`)**:
  - `Tenant`, `Branch`, `BusinessMembership`, `BusinessInvitation`, `PermissionDefinition`, `Role`, `RolePermission`.
  - All 18 categories / 93 permission codes and 7 system role templates in `server/apps/rbac/catalog.py` match `frontend/src/lib/permissions.ts` 1:1.
  - `IsPlatformSuperAdmin`, `HasActiveTenantMembership` (validates URL `<uuid:tenant_id>`, `X-Tenant-ID`, active membership, non-suspended tenant, active role), and `HasTenantPermission`.
- **Storage Metadata & Client (`server/apps/core/models.py`, `server/shared/storage/`)**:
  - `StoredFile` model + `SupabaseStorageService` with tenant-isolated paths (`tenants/{tenant_id}/{folder}/...`), MIME/extension allowlists (`STORAGE_CATEGORIES` covering all 14 categories), Pillow image integrity validation, SHA-256 checksums, and signed upload/download URLs.

---

## 3. Complete Frontend-to-Backend API Mapping (Phases 1–6)

### 3.1 Phase 1 — Auth, Tenancy, Team, Settings, Files & Platform Admin

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `authService.login` | `/api/v1/auth/login/` | `POST` | `apps.accounts.views.LoginView` | **Implemented** |
| `authService.register` | `/api/v1/auth/register/` | `POST` | `apps.accounts.views.RegisterView` | **Implemented** |
| `authService.verifyEmail` | `/api/v1/auth/verify-email/` | `POST` | `apps.accounts.views.VerifyEmailView` | **Implemented** |
| `authService.resendVerification` | `/api/v1/auth/resend-verification/` | `POST` | `apps.accounts.views.ResendVerificationView` | **Implemented** |
| `authService.forgotPassword` | `/api/v1/auth/forgot-password/` | `POST` | `apps.accounts.views.ForgotPasswordView` | **Implemented** |
| `authService.resetPassword` | `/api/v1/auth/reset-password/` | `POST` | `apps.accounts.views.ResetPasswordView` | **Implemented** |
| `authService.logout` | `/api/v1/auth/logout/` | `POST` | `apps.accounts.views.LogoutView` | **Implemented** |
| `httpClient` refresh | `/api/v1/auth/token/refresh/` | `POST` | `apps.accounts.views.TokenRefreshView` | **Implemented** |
| `authService.getSession` | `/api/v1/auth/me/` | `GET` | `apps.accounts.views.MeView` | **Implemented** |
| `authService.updateProfile` | `/api/v1/auth/profile/` | `PATCH` | `apps.accounts.views.ProfileView` (rejects Base64 `data:` UI strings until File API cutover) | **Partial** |
| `authService.changePassword` | `/api/v1/auth/change-password/` | `POST` | `apps.accounts.views.ChangePasswordView` | **Implemented** |
| `tenantService.listMyBusinesses` | `/api/v1/tenants/` | `GET` | `apps.tenancy.views.TenantListCreateView.get` | **Implemented** |
| `tenantService.createBusiness` | `/api/v1/tenants/` | `POST` | `apps.tenancy.views.TenantListCreateView.post` (rejects Base64 `logoUrl` until File API cutover) | **Partial** |
| `tenantService.getBusinessDetails` | `/api/v1/tenants/{tenantId}/` | `GET` | `apps.tenancy.views.TenantDetailView.get` | **Implemented** |
| `API_ENDPOINTS.tenants.update` | `/api/v1/tenants/{tenantId}/` | `PATCH` | `apps.tenancy.views.TenantDetailView.patch` (implemented in Django; unused in `tenantService.ts`) | **Implemented** |
| `tenantService.listBranches` | `/api/v1/tenants/{tenantId}/branches/` | `GET` | `apps.tenancy.views.BranchListCreateView.get` | **Implemented** |
| `tenantService.createBranch` | `/api/v1/tenants/{tenantId}/branches/` | `POST` | `apps.tenancy.views.BranchListCreateView.post` | **Implemented** |
| `tenantService.updateBranch` | `/api/v1/tenants/{tenantId}/branches/{branchId}/` | `PATCH` | `apps.tenancy.views.BranchDetailView.patch` | **Implemented** |
| `tenantService.deleteBranch` | `/api/v1/tenants/{tenantId}/branches/{branchId}/` | `DELETE` | `apps.tenancy.views.BranchDetailView.delete` | **Implemented** |
| `tenantService.listNotifications` | `/api/v1/tenants/{tenantId}/notifications/` | `GET` | `apps.notifications` (moved into shared `notifications` model usable by Phase 1 + Phase 5) | **Missing** |
| `tenantService.markNotificationRead` | `/api/v1/tenants/{tenantId}/notifications/{id}/read/` | `POST` | `apps.notifications` | **Missing** |
| `employeeService.list` | `/api/v1/tenants/{tenantId}/employees/` | `GET` | `apps.tenancy.views.EmployeeListView` | **Implemented** |
| `employeeService.getById` | `/api/v1/tenants/{tenantId}/employees/{employeeId}/` | `GET` | `apps.tenancy.views.EmployeeDetailView.get` | **Implemented** |
| `employeeService.update` | `/api/v1/tenants/{tenantId}/employees/{employeeId}/` | `PATCH` | `apps.tenancy.views.EmployeeDetailView.patch` | **Implemented** |
| `employeeService.toggleStatus` | `/api/v1/tenants/{tenantId}/employees/{employeeId}/status/` | `PATCH` | `apps.tenancy.views.EmployeeStatusView` | **Implemented** |
| `invitationService.lookupByCode` | `/api/v1/invitations/lookup/{code}/` | `GET` | `apps.tenancy.views.InvitationLookupView` | **Implemented** |
| `invitationService.acceptByCode` | `/api/v1/invitations/{code}/accept/` | `POST` | `apps.tenancy.views.InvitationAcceptView` | **Implemented** |
| `invitationService.rejectByCode` | `/api/v1/invitations/{code}/reject/` | `POST` | `apps.tenancy.views.InvitationRejectView` (status `'rejected'` vs mock `'revoked'` UI badge fix needed) | **Partial** |
| `invitationService.listForTenant` | `/api/v1/tenants/{tenantId}/invitations/` | `GET` | `apps.tenancy.views.TenantInvitationListCreateView.get` | **Implemented** |
| `invitationService.createForTenant` | `/api/v1/tenants/{tenantId}/invitations/` | `POST` | `apps.tenancy.views.TenantInvitationListCreateView.post` | **Implemented** |
| `invitationService.revoke` | `/api/v1/tenants/{tenantId}/invitations/{id}/revoke/` | `POST` | `apps.tenancy.views.TenantInvitationRevokeView` | **Implemented** |
| `invitationService.resend` | `/api/v1/tenants/{tenantId}/invitations/{id}/resend/` | `POST` | `apps.tenancy.views.TenantInvitationResendView` | **Implemented** |
| `roleService.list` | `/api/v1/tenants/{tenantId}/roles/` | `GET` | `apps.rbac.views.RoleListCreateView.get` | **Implemented** |
| `roleService.create` | `/api/v1/tenants/{tenantId}/roles/` | `POST` | `apps.rbac.views.RoleListCreateView.post` | **Implemented** |
| `roleService.update` | `/api/v1/tenants/{tenantId}/roles/{roleId}/` | `PATCH` | `apps.rbac.views.RoleDetailView.patch` | **Implemented** |
| `roleService.duplicate` | `/api/v1/tenants/{tenantId}/roles/{roleId}/duplicate/` | `POST` | `apps.rbac.views.RoleDuplicateView` | **Implemented** |
| `roleService.remove` | `/api/v1/tenants/{tenantId}/roles/{roleId}/` | `DELETE` | `apps.rbac.views.RoleDetailView.delete` | **Implemented** |
| `permissionService.getCatalog` | `/api/v1/tenants/{tenantId}/permissions/` | `GET` | `apps.rbac.views.PermissionCatalogView` | **Implemented** |
| `permissionService.updateRolePermissions` | `/api/v1/tenants/{tenantId}/roles/{roleId}/permissions/` | `PATCH` | `apps.rbac.views.RolePermissionsUpdateView` | **Implemented** |
| `businessSettingsService.get` | `/api/v1/tenants/{tenantId}/settings/` | `GET` | `apps.tenancy` (`TenantNotificationPreference` + `Tenant` serializer) | **Missing** |
| `businessSettingsService.updateGeneral` | `/api/v1/tenants/{tenantId}/settings/general/` | `PATCH` | `apps.tenancy` (`UpdateTenantSerializer` subset) | **Missing** |
| `businessSettingsService.updateAddress` | `/api/v1/tenants/{tenantId}/settings/address/` | `PATCH` | `apps.tenancy` (`UpdateTenantSerializer` subset) | **Missing** |
| `businessSettingsService.updateTax` | `/api/v1/tenants/{tenantId}/settings/tax/` | `PATCH` | `apps.tenancy` (`UpdateTenantSerializer` subset) | **Missing** |
| `businessSettingsService.updateRegional` | `/api/v1/tenants/{tenantId}/settings/regional/` | `PATCH` | `apps.tenancy` (`UpdateTenantSerializer` subset) | **Missing** |
| `businessSettingsService.updateNotifications` | `/api/v1/tenants/{tenantId}/settings/notifications/` | `PATCH` | `apps.tenancy.models.TenantNotificationPreference` | **Missing** |
| *(File upload API — replacing Base64/mock refs)* | `/api/v1/tenants/{tenantId}/files/upload/`, `/files/signed-upload/`, `/files/{fileId}/verify/`, `/files/{fileId}/download-url/`, `/files/{fileId}/` | `POST`/`GET`/`DELETE` | `apps.core` (`StoredFile` + `SupabaseStorageService` views) | **Missing** |
| `superAdminService.*` (metrics, businesses, users, settings, subscriptions) | `/api/v1/platform/{metrics,businesses,businesses/{id},businesses/{id}/status,users,subscriptions,settings}/` | `GET`/`PATCH` | `apps.subscriptions`, `apps.audit`, `apps.tenancy`, `apps.accounts`, `apps.core` (`IsPlatformSuperAdmin`) | **Missing** |

### 3.2 Phase 2 — Business Operations (All Missing — New Apps: `catalog`, `suppliers`, `customers`, `warehouses`, `inventory`)

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `productService.getProducts` / `createProduct` | `/api/v1/tenants/{tenantId}/products/` | `GET` / `POST` | `apps.catalog.views.ProductListCreateView` | **Missing** |
| `productService.getProductById` / `updateProduct` / `deleteProduct` | `/api/v1/tenants/{tenantId}/products/{productId}/` | `GET` / `PATCH` / `DELETE` | `apps.catalog.views.ProductDetailView` | **Missing** |
| `productService.bulkUpdateStatus` | `/api/v1/tenants/{tenantId}/products/bulk-status/` | `POST` | `apps.catalog.views.ProductBulkStatusView` | **Missing** |
| `productService.getProductSuppliers` | `/api/v1/tenants/{tenantId}/products/{productId}/suppliers/` | `GET` | `apps.catalog.views.ProductSuppliersView` | **Missing** |
| `productService.getProductActivities` | `/api/v1/tenants/{tenantId}/products/{productId}/activity/` | `GET` | `apps.catalog.views.ProductActivityView` | **Missing** |
| `productService.getCategories` / `createCategory` | `/api/v1/tenants/{tenantId}/categories/` | `GET` / `POST` | `apps.catalog.views.CategoryListCreateView` | **Missing** |
| `productService.updateCategory` / `deleteCategory` | `/api/v1/tenants/{tenantId}/categories/{categoryId}/` | `PATCH` / `DELETE` | `apps.catalog.views.CategoryDetailView` | **Missing** |
| `productService.getBrands` / `createBrand` | `/api/v1/tenants/{tenantId}/brands/` | `GET` / `POST` | `apps.catalog.views.BrandListCreateView` | **Missing** |
| `productService.updateBrand` / `deleteBrand` | `/api/v1/tenants/{tenantId}/brands/{brandId}/` | `PATCH` / `DELETE` | `apps.catalog.views.BrandDetailView` | **Missing** |
| `productService.getUnits` / `createUnit` | `/api/v1/tenants/{tenantId}/units/` | `GET` / `POST` | `apps.catalog.views.UnitListCreateView` | **Missing** |
| `productService.updateUnit` | `/api/v1/tenants/{tenantId}/units/{unitId}/` | `PATCH` | `apps.catalog.views.UnitDetailView` | **Missing** |
| `supplierService.getSuppliers` / `createSupplier` | `/api/v1/tenants/{tenantId}/suppliers/` | `GET` / `POST` | `apps.suppliers.views.SupplierListCreateView` | **Missing** |
| `supplierService.getSupplierById` / `updateSupplier` / `deleteSupplier` | `/api/v1/tenants/{tenantId}/suppliers/{supplierId}/` | `GET` / `PATCH` / `DELETE` | `apps.suppliers.views.SupplierDetailView` | **Missing** |
| `supplierService.getSupplierProducts` / `associateProduct` | `/api/v1/tenants/{tenantId}/suppliers/{supplierId}/products/` | `GET` / `POST` | `apps.suppliers.views.SupplierProductListCreateView` | **Missing** |
| `supplierService.removeProductLink` | `/api/v1/tenants/{tenantId}/suppliers/{supplierId}/products/{linkId}/` | `DELETE` | `apps.suppliers.views.SupplierProductDeleteView` | **Missing** |
| `customerService.getCustomers` / `createCustomer` | `/api/v1/tenants/{tenantId}/customers/` | `GET` / `POST` | `apps.customers.views.CustomerListCreateView` | **Missing** |
| `customerService.getCustomerById` / `updateCustomer` / `deleteCustomer` | `/api/v1/tenants/{tenantId}/customers/{customerId}/` | `GET` / `PATCH` / `DELETE` | `apps.customers.views.CustomerDetailView` | **Missing** |
| `customerService.getCustomerGroups` / `createCustomerGroup` | `/api/v1/tenants/{tenantId}/customer-groups/` | `GET` / `POST` | `apps.customers.views.CustomerGroupListCreateView` | **Missing** |
| `customerService.updateCustomerGroup` | `/api/v1/tenants/{tenantId}/customer-groups/{groupId}/` | `PATCH` | `apps.customers.views.CustomerGroupDetailView` | **Missing** |
| `warehouseService.getWarehouses` / `createWarehouse` | `/api/v1/tenants/{tenantId}/warehouses/` | `GET` / `POST` | `apps.warehouses.views.WarehouseListCreateView` | **Missing** |
| `warehouseService.getWarehouseById` / `updateWarehouse` / `deleteWarehouse` | `/api/v1/tenants/{tenantId}/warehouses/{warehouseId}/` | `GET` / `PATCH` / `DELETE` | `apps.warehouses.views.WarehouseDetailView` | **Missing** |
| `warehouseService.getStorageLocations` / `createStorageLocation` | `/api/v1/tenants/{tenantId}/storage-locations/` | `GET` / `POST` | `apps.warehouses.views.StorageLocationListCreateView` | **Missing** |
| `warehouseService.updateStorageLocation` | `/api/v1/tenants/{tenantId}/storage-locations/{locationId}/` | `PATCH` | `apps.warehouses.views.StorageLocationDetailView` | **Missing** |
| `inventoryService.getStockOverview` | `/api/v1/tenants/{tenantId}/inventory/` | `GET` | `apps.inventory.views.InventoryOverviewView` | **Missing** |
| `inventoryService.getStockByProduct` | `/api/v1/tenants/{tenantId}/inventory/products/{productId}/` | `GET` | `apps.inventory.views.ProductInventoryView` | **Missing** |
| `inventoryService.getStockByWarehouse` | `/api/v1/tenants/{tenantId}/inventory/warehouses/{warehouseId}/` | `GET` | `apps.inventory.views.WarehouseInventoryView` | **Missing** |
| `inventoryService.getStockMovements` | `/api/v1/tenants/{tenantId}/inventory/movements/` | `GET` | `apps.inventory.views.StockMovementListView` | **Missing** |
| `inventoryService.createStockAdjustment` | `/api/v1/tenants/{tenantId}/inventory/adjustments/` | `POST` | `apps.inventory.views.StockAdjustmentCreateView` | **Missing** |
| `inventoryService.getTransfers` / `createStockTransfer` | `/api/v1/tenants/{tenantId}/inventory/transfers/` | `GET` / `POST` | `apps.inventory.views.StockTransferListCreateView` | **Missing** |
| `inventoryService.updateTransferStatus` | `/api/v1/tenants/{tenantId}/inventory/transfers/{transferId}/status/` | `PATCH` | `apps.inventory.views.StockTransferStatusView` | **Missing** |
| `inventoryService.getLowStockProducts` | `/api/v1/tenants/{tenantId}/inventory/low-stock/` | `GET` | `apps.inventory.views.LowStockView` | **Missing** |
| `inventoryService.getPurchaseRequisitions` / `createPurchaseRequisition` | `/api/v1/tenants/{tenantId}/inventory/requisitions/` | `GET` / `POST` | `apps.inventory.views.LowStockRequisitionView` | **Missing** |
| `inventoryService.getBatches` / `createBatch` | `/api/v1/tenants/{tenantId}/inventory/batches/` | `GET` / `POST` | `apps.inventory.views.BatchListCreateView` | **Missing** |

### 3.3 Phase 3 — Purchasing, Sales, Fulfilment, Billing, Returns (All Missing — New Apps: `purchasing`, `sales`, `returns`)

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `purchasingService.getDashboard` | `/api/v1/tenants/{tenantId}/purchasing/dashboard/` | `GET` | `apps.purchasing.views.PurchaseDashboardView` | **Missing** |
| `purchasingService.getRequisitions` / `createRequisition` | `/api/v1/tenants/{tenantId}/purchasing/requisitions/` | `GET` / `POST` | `apps.purchasing.views.PurchaseRequisitionListCreateView` | **Missing** |
| `purchasingService.requisitionAction` | `/api/v1/tenants/{tenantId}/purchasing/requisitions/{id}/{submit\|approve\|reject\|cancel\|comments\|convert-to-po}/` | `POST` | `apps.purchasing.views.PurchaseRequisitionActionView` | **Missing** |
| `purchasingService.getSupplierQuotations` / `createSupplierQuotation` | `/api/v1/tenants/{tenantId}/purchasing/quotations/` | `GET` / `POST` | `apps.purchasing.views.SupplierQuotationListCreateView` | **Missing** |
| `purchasingService.quotationAction` | `/api/v1/tenants/{tenantId}/purchasing/quotations/{id}/{accept\|reject\|convert-to-po}/` | `POST` | `apps.purchasing.views.SupplierQuotationActionView` | **Missing** |
| `purchasingService.getPurchaseOrders` / `createPurchaseOrder` | `/api/v1/tenants/{tenantId}/purchasing/orders/` | `GET` / `POST` | `apps.purchasing.views.PurchaseOrderListCreateView` | **Missing** |
| `purchasingService.getPurchaseOrderById` / `updatePurchaseOrder` | `/api/v1/tenants/{tenantId}/purchasing/orders/{id}/` | `GET` / `PATCH` | `apps.purchasing.views.PurchaseOrderDetailView` | **Missing** |
| `purchasingService.orderAction` | `/api/v1/tenants/{tenantId}/purchasing/orders/{id}/{submit\|approve\|reject\|send\|confirm\|update-delivery-date\|cancel}/` | `POST` | `apps.purchasing.views.PurchaseOrderActionView` | **Missing** |
| `purchasingService.getGrns` / `createGrn` | `/api/v1/tenants/{tenantId}/purchasing/grns/` | `GET` / `POST` | `apps.purchasing.views.GoodsReceiptListCreateView` | **Missing** |
| `salesService.getDashboard` | `/api/v1/tenants/{tenantId}/sales/dashboard/` | `GET` | `apps.sales.views.SalesDashboardView` | **Missing** |
| `salesService.getQuotations` / `createQuotation` | `/api/v1/tenants/{tenantId}/sales/quotations/` | `GET` / `POST` | `apps.sales.views.SalesQuotationListCreateView` | **Missing** |
| `salesService.quotationAction` | `/api/v1/tenants/{tenantId}/sales/quotations/{id}/{send\|accept\|reject\|duplicate\|convert-to-order}/` | `POST` | `apps.sales.views.SalesQuotationActionView` | **Missing** |
| `salesService.getOrders` / `createOrder` | `/api/v1/tenants/{tenantId}/sales/orders/` | `GET` / `POST` | `apps.sales.views.SalesOrderListCreateView` | **Missing** |
| `salesService.getOrderDetail` | `/api/v1/tenants/{tenantId}/sales/orders/{id}/` | `GET` | `apps.sales.views.SalesOrderDetailView` | **Missing** |
| `salesService.orderAction` | `/api/v1/tenants/{tenantId}/sales/orders/{id}/{confirm\|cancel\|approve-credit}/` | `POST` | `apps.sales.views.SalesOrderActionView` | **Missing** |
| `fulfilmentService.getDashboard` | `/api/v1/tenants/{tenantId}/fulfilment/dashboard/` | `GET` | `apps.sales.views.FulfilmentDashboardView` | **Missing** |
| `fulfilmentService.getPickingLists` / `createPickingList` | `/api/v1/tenants/{tenantId}/fulfilment/picking/` | `GET` / `POST` | `apps.sales.views.PickingListView` | **Missing** |
| `fulfilmentService.pickingAction` | `/api/v1/tenants/{tenantId}/fulfilment/picking/{id}/{assign\|update-item\|complete}/` | `POST` | `apps.sales.views.PickingActionView` | **Missing** |
| `fulfilmentService.getPackingRecords` / `createPackingRecord` | `/api/v1/tenants/{tenantId}/fulfilment/packing/` | `GET` / `POST` | `apps.sales.views.PackingRecordView` | **Missing** |
| `fulfilmentService.getDispatches` / `prepareDispatch` | `/api/v1/tenants/{tenantId}/fulfilment/dispatches/` | `GET` / `POST` | `apps.sales.views.DispatchListCreateView` | **Missing** |
| `fulfilmentService.dispatchAction` | `/api/v1/tenants/{tenantId}/fulfilment/dispatches/{id}/{dispatch\|deliver}/` | `POST` | `apps.sales.views.DispatchActionView` | **Missing** |
| `billingService.getInvoices` / `createInvoice` | `/api/v1/tenants/{tenantId}/billing/invoices/` | `GET` / `POST` | `apps.sales.views.SalesInvoiceListCreateView` | **Missing** |
| `billingService.getInvoiceDetail` | `/api/v1/tenants/{tenantId}/billing/invoices/{id}/` | `GET` | `apps.sales.views.SalesInvoiceDetailView` | **Missing** |
| `billingService.invoiceAction` | `/api/v1/tenants/{tenantId}/billing/invoices/{id}/{issue\|cancel}/` | `POST` | `apps.sales.views.SalesInvoiceActionView` | **Missing** |
| `billingService.recordInvoicePayment` | `/api/v1/tenants/{tenantId}/billing/invoices/{id}/payments/` | `POST` | `apps.sales.views.SalesInvoicePaymentView` | **Missing** |
| `billingService.getPurchaseBills` / `createPurchaseBill` | `/api/v1/tenants/{tenantId}/purchasing/bills/` | `GET` / `POST` | `apps.purchasing.views.PurchaseBillListCreateView` | **Missing** |
| `billingService.cancelPurchaseBill` | `/api/v1/tenants/{tenantId}/purchasing/bills/{id}/cancel/` | `POST` | `apps.purchasing.views.PurchaseBillCancelView` | **Missing** |
| `billingService.recordBillPayment` | `/api/v1/tenants/{tenantId}/purchasing/bills/{id}/payments/` | `POST` | `apps.purchasing.views.PurchaseBillPaymentView` | **Missing** |
| `billingService.getPayments` | `/api/v1/tenants/{tenantId}/billing/payments/` | `GET` | `apps.finance.views.PaymentListView` | **Missing** |
| `billingService.getCreditNotes` | `/api/v1/tenants/{tenantId}/billing/credit-notes/` | `GET` | `apps.returns.views.CreditNoteListView` | **Missing** |
| `billingService.getDebitNotes` | `/api/v1/tenants/{tenantId}/billing/debit-notes/` | `GET` | `apps.returns.views.DebitNoteListView` | **Missing** |
| `returnsService.getSalesReturns` / `createSalesReturn` | `/api/v1/tenants/{tenantId}/returns/sales/` | `GET` / `POST` | `apps.returns.views.SalesReturnListCreateView` | **Missing** |
| `returnsService.salesReturnAction` | `/api/v1/tenants/{tenantId}/returns/sales/{id}/{submit\|approve\|reject\|inspect-process\|create-replacement}/` | `POST` | `apps.returns.views.SalesReturnActionView` | **Missing** |
| `returnsService.getPurchaseReturns` / `createPurchaseReturn` | `/api/v1/tenants/{tenantId}/returns/purchases/` | `GET` / `POST` | `apps.returns.views.PurchaseReturnListCreateView` | **Missing** |
| `returnsService.purchaseReturnAction` | `/api/v1/tenants/{tenantId}/returns/purchases/{id}/{approve\|dispatch\|complete\|cancel}/` | `POST` | `apps.returns.views.PurchaseReturnActionView` | **Missing** |
| `returnsService.getReplacements` | `/api/v1/tenants/{tenantId}/returns/replacements/` | `GET` | `apps.returns.views.ReplacementOrderListView` | **Missing** |

### 3.4 Phase 4 — Finance, Accounting, Expenses & Banking (All Missing — New App: `finance`)

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `financeService.getDashboard` | `/api/v1/tenants/{tenantId}/finance/dashboard/` | `GET` | `apps.finance.views.FinanceDashboardView` | **Missing** |
| `financeService.getAccounts` / `createAccount` | `/api/v1/tenants/{tenantId}/finance/accounts/` | `GET` / `POST` | `apps.finance.views.LedgerAccountListCreateView` | **Missing** |
| `financeService.updateAccount` | `/api/v1/tenants/{tenantId}/finance/accounts/{id}/` | `PATCH` | `apps.finance.views.LedgerAccountDetailView` | **Missing** |
| `financeService.getPeriods` | `/api/v1/tenants/{tenantId}/finance/periods/` | `GET` | `apps.finance.views.FiscalPeriodListView` | **Missing** |
| `financeService.periodAction` | `/api/v1/tenants/{tenantId}/finance/periods/{id}/{soft-close\|close\|reopen}/` | `POST` | `apps.finance.views.FiscalPeriodActionView` | **Missing** |
| `financeService.getJournals` / `createJournal` | `/api/v1/tenants/{tenantId}/finance/journals/` | `GET` / `POST` | `apps.finance.views.JournalEntryListCreateView` | **Missing** |
| `financeService.getJournalById` | `/api/v1/tenants/{tenantId}/finance/journals/{id}/` | `GET` | `apps.finance.views.JournalEntryDetailView` | **Missing** |
| `financeService.postJournal` / `reverseJournal` / `discardDraftJournal` | `/api/v1/tenants/{tenantId}/finance/journals/{id}/{post\|reverse\|discard}/` | `POST` | `apps.finance.views.JournalEntryActionView` | **Missing** |
| `financeService.getGeneralLedger` | `/api/v1/tenants/{tenantId}/finance/reports/general-ledger/` | `GET` | `apps.finance.views.GeneralLedgerReportView` | **Missing** |
| `financeService.getTrialBalance` | `/api/v1/tenants/{tenantId}/finance/reports/trial-balance/` | `GET` | `apps.finance.views.TrialBalanceReportView` | **Missing** |
| `financeService.getFinancialStatements` | `/api/v1/tenants/{tenantId}/finance/reports/statements/` | `GET` | `apps.finance.views.FinancialStatementsReportView` | **Missing** |
| `financeService.getCashFlowStatement` | `/api/v1/tenants/{tenantId}/finance/reports/cash-flow/` | `GET` | `apps.finance.views.CashFlowStatementView` | **Missing** |
| `financeService.getSubledger` | `/api/v1/tenants/{tenantId}/finance/subledgers/` | `GET` | `apps.finance.views.SubledgerSummaryView` | **Missing** |
| `financeService.getBankAccounts` / `createBankAccount` | `/api/v1/tenants/{tenantId}/finance/bank-accounts/` | `GET` / `POST` | `apps.finance.views.BankAccountListCreateView` | **Missing** |
| `financeService.updateBankAccount` | `/api/v1/tenants/{tenantId}/finance/bank-accounts/{id}/` | `PATCH` | `apps.finance.views.BankAccountDetailView` | **Missing** |
| `financeService.getReconciliationLines` / `addStatementLine` | `/api/v1/tenants/{tenantId}/finance/reconciliation/lines/` | `GET` / `POST` | `apps.finance.views.StatementLineListCreateView` | **Missing** |
| `financeService.reconciliationAction` | `/api/v1/tenants/{tenantId}/finance/reconciliation/lines/{id}/{match\|unmatch\|exclude}/` | `POST` | `apps.finance.views.StatementLineActionView` | **Missing** |
| `financeService.getExpenses` / `createExpense` | `/api/v1/tenants/{tenantId}/finance/expenses/` | `GET` / `POST` | `apps.finance.views.ExpenseVoucherListCreateView` | **Missing** |
| `financeService.expenseAction` | `/api/v1/tenants/{tenantId}/finance/expenses/{id}/{approve\|post\|cancel}/` | `POST` | `apps.finance.views.ExpenseVoucherActionView` | **Missing** |
| `financeService.getGstTaxSummary` | `/api/v1/tenants/{tenantId}/finance/tax/gst-summary/` | `GET` | `apps.finance.views.GstTaxSummaryView` | **Missing** |

### 3.5 Phase 5 — Logistics, Communications & Automation (All Missing — New Apps: `logistics`, `communications`, `automation`)

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `logisticsService.getDeliveries` / `createDeliveryTask` | `/api/v1/tenants/{tenantId}/logistics/deliveries/` | `GET` / `POST` | `apps.logistics.views.DeliveryTaskListCreateView` | **Missing** |
| `logisticsService.getDeliveryById` | `/api/v1/tenants/{tenantId}/logistics/deliveries/{id}/` | `GET` | `apps.logistics.views.DeliveryTaskDetailView` | **Missing** |
| `logisticsService.assignDriver` | `/api/v1/tenants/{tenantId}/logistics/deliveries/{id}/assign/` | `POST` | `apps.logistics.views.DeliveryAssignView` | **Missing** |
| `logisticsService.updateDeliveryStatus` | `/api/v1/tenants/{tenantId}/logistics/deliveries/{id}/status/` | `POST` | `apps.logistics.views.DeliveryStatusActionView` | **Missing** |
| `logisticsService.completeDeliveryWithProof` | `/api/v1/tenants/{tenantId}/logistics/deliveries/{id}/complete/` | `POST` | `apps.logistics.views.DeliveryCompleteView` | **Missing** |
| `logisticsService.getRoutes` / `createRoute` | `/api/v1/tenants/{tenantId}/logistics/routes/` | `GET` / `POST` | `apps.logistics.views.DeliveryRouteListCreateView` | **Missing** |
| `logisticsService.routeAction` | `/api/v1/tenants/{tenantId}/logistics/routes/{id}/{start\|complete\|cancel}/` | `POST` | `apps.logistics.views.DeliveryRouteActionView` | **Missing** |
| `logisticsService.getDrivers` | `/api/v1/tenants/{tenantId}/logistics/drivers/` | `GET` | `apps.logistics.views.DeliveryDriverListView` | **Missing** |
| `logisticsService.trackShipment` | `/api/v1/tenants/{tenantId}/logistics/tracking/{ref}/` | `GET` | `apps.logistics.views.ShipmentTrackingView` | **Missing** |
| `communicationsService.getHistory` | `/api/v1/tenants/{tenantId}/communications/history/` | `GET` | `apps.communications.views.CommunicationHistoryView` | **Missing** |
| `communicationsService.sendMessage` | `/api/v1/tenants/{tenantId}/communications/send/` | `POST` | `apps.communications.views.CommunicationSendView` | **Missing** |
| `communicationsService.getProviders` | `/api/v1/tenants/{tenantId}/communications/providers/` | `GET` | `apps.communications.views.ProviderConfigListView` | **Missing** |
| `communicationsService.updateProvider` | `/api/v1/tenants/{tenantId}/communications/providers/{channel}/` | `PATCH` | `apps.communications.views.ProviderConfigUpdateView` | **Missing** |
| `communicationsService.getConsents` / `updateConsent` | `/api/v1/tenants/{tenantId}/communications/consents/` | `GET` / `PATCH` | `apps.communications.views.RecipientConsentView` | **Missing** |
| `communicationsService.getFollowUpTasks` | `/api/v1/tenants/{tenantId}/communications/follow-ups/` | `GET` | `apps.communications.views.FollowUpTaskListView` | **Missing** |
| `communicationsService.followUpAction` | `/api/v1/tenants/{tenantId}/communications/follow-ups/{id}/{complete\|dismiss}/` | `POST` | `apps.communications.views.FollowUpTaskActionView` | **Missing** |
| `automationService.getRules` / `createRule` | `/api/v1/tenants/{tenantId}/automation/rules/` | `GET` / `POST` | `apps.automation.views.AutomationRuleListCreateView` | **Missing** |
| `automationService.updateRule` | `/api/v1/tenants/{tenantId}/automation/rules/{id}/` | `PATCH` | `apps.automation.views.AutomationRuleDetailView` | **Missing** |
| `automationService.toggleRule` | `/api/v1/tenants/{tenantId}/automation/rules/{id}/toggle/` | `POST` | `apps.automation.views.AutomationRuleToggleView` | **Missing** |
| `automationService.getExecutions` | `/api/v1/tenants/{tenantId}/automation/executions/` | `GET` | `apps.automation.views.AutomationExecutionListView` | **Missing** |
| `automationService.executionAction` | `/api/v1/tenants/{tenantId}/automation/executions/{id}/{retry\|cancel}/` | `POST` | `apps.automation.views.AutomationExecutionActionView` | **Missing** |
| `automationService.getEvents` | `/api/v1/tenants/{tenantId}/automation/events/` | `GET` | `apps.automation.views.DomainEventListView` | **Missing** |
| `automationService.runScheduledRules` | `/api/v1/tenants/{tenantId}/automation/schedules/run/` | `POST` | `apps.automation.views.ScheduledAutomationTriggerView` | **Missing** |

### 3.6 Phase 6 — Analytics, Reports, Subscriptions & Governance (All Missing — New Apps: `analytics`, `subscriptions`, `audit`)

| Frontend Service | Required Endpoint | HTTP | Backend Implementation | Status |
|---|---|---|---|---|
| `analyticsService.getExecutiveOverview` | `/api/v1/tenants/{tenantId}/analytics/executive/` | `GET` | `apps.analytics.views.ExecutiveAnalyticsView` | **Missing** |
| `analyticsService.getOperationsBundle` | `/api/v1/tenants/{tenantId}/analytics/operations/` | `GET` | `apps.analytics.views.OperationsAnalyticsView` | **Missing** |
| `analyticsService.getDemandForecasting` | `/api/v1/tenants/{tenantId}/analytics/forecasting/` | `GET` | `apps.analytics.views.DemandForecastView` | **Missing** |
| `analyticsService.getReportCatalog` | `/api/v1/tenants/{tenantId}/analytics/reports/catalog/` | `GET` | `apps.analytics.views.ReportCatalogView` | **Missing** |
| `analyticsService.runCustomReport` | `/api/v1/tenants/{tenantId}/analytics/reports/run/` | `POST` | `apps.analytics.views.RunCustomReportView` | **Missing** |
| `analyticsService.exportCustomReport` | `/api/v1/tenants/{tenantId}/analytics/reports/export/` | `POST` | `apps.analytics.views.ExportCustomReportView` | **Missing** |
| `analyticsService.getExportHistory` | `/api/v1/tenants/{tenantId}/analytics/exports/` | `GET` | `apps.analytics.views.ExportHistoryView` | **Missing** |
| `analyticsService.getScheduledReports` / `createScheduledReport` | `/api/v1/tenants/{tenantId}/analytics/scheduled-reports/` | `GET` / `POST` | `apps.analytics.views.ScheduledReportListCreateView` | **Missing** |
| `analyticsService.scheduledReportAction` | `/api/v1/tenants/{tenantId}/analytics/scheduled-reports/{id}/{toggle\|run-now}/` | `POST` | `apps.analytics.views.ScheduledReportActionView` | **Missing** |
| `analyticsService.getInsights` | `/api/v1/tenants/{tenantId}/analytics/insights/` | `GET` | `apps.analytics.views.InsightsView` | **Missing** |
| `superAdminService.listPlans` / `listSubscriptions` | `/api/v1/platform/plans/`, `/platform/subscriptions/` | `GET` | `apps.subscriptions.views.PlanListView` | **Missing** |
| `superAdminService.updatePlan` | `/api/v1/platform/plans/{planId}/` | `PATCH` | `apps.subscriptions.views.PlanDetailView` | **Missing** |
| `superAdminService.listTenantSubscriptions` / `updateTenantSubscription` | `/api/v1/platform/subscriptions/tenants/`, `/tenants/{tenantId}/` | `GET` / `PATCH` | `apps.subscriptions.views.TenantSubscriptionView` | **Missing** |
| `superAdminService.listUsageMonitoring` | `/api/v1/platform/usage/` | `GET` | `apps.analytics.views.PlatformTenantUsageView` (strictly zero-PII aggregate counts) | **Missing** |
| `superAdminService.listIntegrations` / `updateIntegration` | `/api/v1/platform/integrations/`, `/{key}/` | `GET` / `PATCH` | `apps.subscriptions.views.PlatformIntegrationView` | **Missing** |
| `superAdminService.listAuditLogs` | `/api/v1/platform/audit-logs/` | `GET` | `apps.audit.views.PlatformAuditLogListView` | **Missing** |

---

## 4. Database Architecture, Models & Cross-Cutting Invariants

### 4.1 Relational App Layout (`server/apps/`)

| Django App | Models Owned | Core Invariants |
|---|---|---|
| `core` | `StoredFile`, `IdempotencyRecord`, `DocumentSequence`, `PlatformSetting` | Tenant-aware storage paths (`business-private`/`business-public`), atomic `(tenant_id, endpoint, key)` idempotency lock, gap-free transactional sequence counters (`SO-`, `PO-`, `GRN-`, `INV-`, `BILL-`, `JE-`, etc.). |
| `accounts` | `User`, `EmailVerificationCode`, `PasswordResetToken` | Custom email user model (`AUTH_USER_MODEL`), hashed single-use OTPs/tokens, refresh blacklisting on reset/change. |
| `tenancy` | `Tenant`, `Branch`, `BusinessMembership`, `BusinessInvitation`, `TenantNotificationPreference` | Atomic 7-role + owner + primary-branch bootstrap; `uq_tenancy_membership_user_tenant`; `uq_tenancy_single_primary_branch_per_tenant`; tenant isolation verified against URL + `X-Tenant-ID`. |
| `rbac` | `PermissionDefinition`, `Role`, `RolePermission` | 18 categories / 93 codes; `OWNER_PROTECTED_PERMISSIONS`; `uq_rbac_single_owner_role_per_tenant`. |
| `catalog` | `ProductCategory`, `ProductBrand`, `UnitOfMeasurement`, `Product`, `UnitConversionRule`, `ProductVariant`, `ProductActivityLog` | `(tenant_id, sku)` and `(tenant_id, barcode)` uniqueness; `minSellingPrice <= wholesalePrice`; category cycle guard & referential deletion checks. |
| `suppliers` | `Supplier`, `SupplierProductLink`, `SupplierAttachment` (`StoredFile` FK) | `(tenant_id, code)` unique; opening balance > 0 posts opening GL journal cleanly. |
| `customers` | `CustomerGroup`, `Customer`, `CustomerProductDiscount`, `CustomerAttachment` (`StoredFile` FK) | `(tenant_id, code)` unique; backend credit limit calculation synced with AR subledger. |
| `warehouses` | `Warehouse`, `StorageLocation` | `(tenant_id, code)` unique; single default warehouse per tenant; strict `zone -> rack -> shelf -> bin` parent validation. |
| `inventory` | `InventoryStock`, `InventoryBatch`, `StockMovement`, `StockTransfer` | `SELECT FOR UPDATE` locking on every stock mutation; derived `sellable = available + reserved`, `physical = sellable + damaged`; `NUMERIC(14, 3)` quantities; perpetual WAC cost layer tracking (`unit_wac_minor`); append-only `StockMovement`. |
| `purchasing` | `PurchaseRequisition`, `RequisitionItem`, `RequisitionComment`, `SupplierQuotation`, `SupplierQuotationItem`, `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceiptNote`, `GrnItem`, `PurchaseBill`, `PurchaseBillItem` | Strict separation: PO creates no stock; posted GRN atomically updates WAC *before* stock increment; Purchase Bill consumes GRNs without inflating inventory; cancellation checks paid/debited state & reverses GL. |
| `sales` | `SalesQuotation`, `SalesQuotationItem`, `SalesOrder`, `SalesOrderItem`, `PickingList`, `PickingItem`, `PackingRecord`, `PackingBox`, `PackingBoxItem`, `DispatchRecord`, `DispatchItem`, `SalesInvoice`, `SalesInvoiceItem` | Confirm reserves `available -> reserved` inside lock (`409` duplicate guard); price floor & credit overrides require `sales.approve_discount`; cancel releases reservations; pick -> pack -> dispatch (`stockDeducted` idempotent lock + COGS posting); pro-rata partial-invoice discount/charge allocation. |
| `returns` | `SalesReturn`, `SalesReturnItem`, `CreditNote`, `PurchaseReturn`, `PurchaseReturnItem`, `DebitNote`, `ReplacementOrder` | Caps returned qty against `dispatched - prior` / `received - prior`; QC inspection enforces atomic `stockPosted` guard; restock vs damaged loss vs COGS vs $0 replacement postings; AR/AP credit/debit application capped at outstanding. |
| `finance` | `LedgerAccount`, `FiscalPeriod`, `JournalEntry`, `JournalLine`, `CashBankAccount`, `BankStatementLine`, `ExpenseVoucher`, `PaymentRecord` | `NUMERIC(18, 2)` / integer minor units (`BigIntegerField` + serialized `DecimalString`); balanced debits == credits (`> 0`); immutable posted journals (`409 JOURNAL_IMMUTABLE`); period locks (`open` / `soft_closed` + override perm / `closed`); system control account protection; 1:1 bank reconciliation (`STATEMENT_LINE_ALREADY_RECONCILED` / `JOURNAL_ALREADY_MATCHED`); tax regime guards (`Regular GST`, `Composition Scheme`, `Unregistered`, `VAT / International`). |
| `logistics` | `DeliveryTask`, `DeliveryTaskItem`, `DeliveryRoute`, `DeliveryRouteStop`, `ShipmentTrackingEvent` | Extends `DispatchRecord` 1:1 without duplicating stock/COGS postings; POD files linked via `StoredFile` (`business-private`); syncs delivery completion back to `DispatchRecord` & `SalesOrder`. |
| `communications` | `Notification`, `CommunicationChannelConfig`, `RecipientConsent`, `CommunicationLog`, `CustomerFollowUpTask` | Reused for Phase 1 workspace notifications + Phase 5 comms; mock WhatsApp/Email/SMS provider boundary clearly marked `isMockProvider=True` unless real provider keys exist; secret/PAN/GSTIN redaction before outbound dispatch. |
| `automation` | `DomainEvent`, `AutomationRule`, `AutomationExecution` | Transactional event log written in `transaction.atomic()` and queued via `transaction.on_commit()` + Celery task; recursion depth limit `2` & visited-rule cycle guard; idempotent execution keys & exponential retry backoff. |
| `analytics` | `CustomReportExport`, `ScheduledReport` | Derived strictly from DB aggregations and posted GL (`status in ('posted', 'reversed')`); explicit allowlisted column catalog with `1000`-row export cap & double-RBAC (`analytics.*` + dataset permission); exports persisted in `business-private` via `StoredFile`. |
| `subscriptions` & `audit` | `SubscriptionPlan`, `TenantSubscription`, `PlatformIntegration`, `PlatformAuditLog` | SaaS governance isolated behind `IsPlatformSuperAdmin`; encrypted credential metadata; immutable audit trail; zero-PII `/platform/usage/`. |

---

## 5. Identified Contract Discrepancies to Fix Cleanly During Implementation

1. **`httpClient.ts` Cold-Start `/auth/me/` 401 Loop & Missing Helpers**: Exclude `/auth/me/`, `/auth/verify-email/`, `/auth/reset-password/`, `/auth/forgot-password/` from automatic refresh interception; add `apiUpload` (`FormData` + progress) and `AbortSignal` support; lazily `import()` `mockAdapter.ts` in `bootstrap.ts` so `api` builds stay lean.
2. **File Uploads (Replace Base64 & Mock Stubs)**: Expose `/tenants/{tenant_id}/files/*` on `apps.core`, create `fileService.ts` + shared upload flow on the frontend so `AccountSettingsSection`, `GeneralSettingsSection`, `CreateBusinessPage`, `ProductFormPage`, `SupplierFormPage`, and `DeliveriesPage` upload files to Supabase Storage and pass `StoredFile` paths/URLs instead of `data:...` Base64 or `mock://pods/...`.
3. **Phase 1 Settings & Notifications**: Add `GET/PATCH /tenants/{tenant_id}/settings/*` (`apps.tenancy`) and `GET/POST /tenants/{tenant_id}/notifications/*` (`apps.communications` / `apps.notifications`) so `fetchTenantContext` and `BusinessSettings` pages work cleanly in API mode.
4. **Invitation `'rejected'` Status Parity**: Update `InvitationStatus` in `frontend/src/types/invitation.ts` and badge maps in `InvitationsPage.tsx` / `JoinBusinessPage.tsx` to handle `'rejected'` cleanly alongside `'revoked'`.
5. **Phase 2/3 Monetary Interop (`DecimalField` vs JS `number`)**: Ensure Phase 2/3 API serializers and `frontend/src/utils/format.ts` / adapters handle numeric vs decimal string serialization safely without IEEE-754 drift, while keeping Phase 4/6 exact `DecimalString` boundaries.
6. **Super Admin Error Code Parity**: Standardize unauthorized platform-admin errors to `PLATFORM_ADMIN_REQUIRED` across backend and frontend expectations.
7. **Unwrapped Lists vs `StandardResultsSetPagination`**: Explicitly disable DRF pagination (`pagination_class = None`) on every endpoint typed as `T[]` (`branches`, `roles`, `invitations`, `categories`, `brands`, `units`, `customer-groups`, `storage-locations`, `transfers`, `low-stock`, `batches`, `supplier quotations`, `sales quotations`, `picking`, `packing`, `dispatches`, `bills`, `payments`, `credit-notes`, `debit-notes`, `sales returns`, `purchase returns`, `replacements`, `finance accounts/periods/bank-accounts/reconciliation/expenses`, `logistics/*`, `communications/*`, `automation/*`, `analytics/{exports,scheduled-reports,insights}`, `platform/*`).

---

## 6. Phased Execution & Testing Sequence

1. **Step A — Phase 1 Completion & Supabase File APIs (`core`, `tenancy`, `communications.Notification`, `subscriptions`/`audit` core)**:
   - Expose `/tenants/{tenant_id}/files/` (`upload`, `signed-upload`, `verify`, `download-url`, `delete`) using `SupabaseStorageService` + `StoredFile`.
   - Implement `GET/PATCH /tenants/{tenant_id}/settings/*` + `TenantNotificationPreference`.
   - Implement `Notification` (`GET /tenants/{tenant_id}/notifications/`, `POST .../read/`).
   - Implement Phase 1 Platform Super Admin endpoints (`/platform/{metrics,businesses,users,settings,subscriptions}`).
   - Migrate, validate OpenAPI (`0` warnings), and pass all database-backed Phase 1 + Storage API integration tests.
2. **Step B — Phase 2 Business Operations (`catalog`, `suppliers`, `customers`, `warehouses`, `inventory`)**:
   - Models, constraints, `SELECT FOR UPDATE` stock service (`InventoryService`), migrations, DRF endpoints, OpenAPI check, and concurrency/tenant-isolation tests.
3. **Step C — Phase 3 Purchasing, Sales, Fulfilment, Billing & Returns (`purchasing`, `sales`, `returns`)**:
   - Requisitions, supplier/sales quotations, POs, atomic GRNs with WAC calculation, SO reservations, pick/pack/dispatch, pro-rata tax invoices, purchase bills, payments, returns QC, credit/debit notes, and $0 replacements. Tests for partial receipts/dispatches, over-invoicing/overpayment blocks, cancellation release, and idempotency.
4. **Step D — Phase 4 Double-Entry Finance & Accounting (`finance`)**:
   - 28-account COA bootstrap, fiscal periods, immutable journals, double-entry engine wired cleanly into Phase 2/3 events (`GRN`, `Bill`, `Invoice`, `Dispatch COGS`, `Payment`, `Credit/Debit Note`, `Stock Adjustment`, `Opening Balance`), GL/TB/P&L/BS/Indirect Cash Flow, AR/AP subledgers, 1:1 bank reconciliation, expense vouchers, GST reports. Full accounting reconciliation test suite.
5. **Step E — Phase 5 Logistics, Communications & Automation (`logistics`, `communications`, `automation`)**:
   - Delivery tasks/routes/tracking synced from `DispatchRecord` + POD `StoredFile` uploads, comms history + consent/redaction + mock external provider boundaries, transactional `DomainEvent` + `AutomationRule` + Celery workers + retry/idempotency tests.
6. **Step F — Phase 6 Analytics, Custom Reports, Subscriptions & Governance (`analytics`, `subscriptions`, `audit`)**:
   - DB-aggregated Executive/Operations dashboards, deterministic demand forecasting & reorder planner, allowlisted custom report runner & audited `StoredFile` exports, scheduled reports via Celery Beat contract, plan/subscription/usage monitoring (zero-PII) & platform audit logs.
7. **Step G — Frontend Integration (`frontend/`) & End-to-End Verification**:
   - Fix `httpClient.ts`, `bootstrap.ts`, `InvitationStatus`, mock-only UI panels (`DemoCredentialsPanel`, hardcoded mock badges), wire `<FileUploadField />` / Supabase upload calls, switch `VITE_API_MODE=api` pointing to `http://localhost:8000/api/v1`, run TypeScript typecheck/Vite build (`npm run typecheck && npm run build`) + live end-to-end API/UI verification, and generate all remaining `docs/*.md` deliverables.
