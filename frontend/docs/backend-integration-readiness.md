# Vantix Wholesale OS — Frontend Backend Integration Readiness Audit

> **Audit Scope & Status:** Complete architectural audit of the React + TypeScript + Vite frontend (`frontend/`) across Phases 1–6 in preparation for connecting Django REST Framework (`server/`), Supabase PostgreSQL, Supabase Storage, Redis/Celery, and later Node.js + Socket.IO.
>
> **Reality Notice:** Every domain endpoint currently executes in-browser via `src/services/mock/mockAdapter.ts` (`VITE_API_MODE=mock`). **No backend integration or live API connectivity is claimed complete.** Every endpoint listed in Section 5 is a **proposed Django REST Framework contract**, verified against existing frontend service files and `frontend/docs/API_INTEGRATION.md`.

---

## 1. Frontend Architecture Overview

| Concern | Verified Implementation (`frontend/`) |
| :--- | :--- |
| **Framework & Build Tool** | **React `19.0.0`** + **TypeScript `5.7.3`** + **Vite `6.2.0`** (with `@vitejs/plugin-react` `4.3.4`). **Not Next.js** (do not introduce SSR/Next middleware patterns). |
| **Styling System** | **Tailwind CSS v4** (`@tailwindcss/vite` `4.0.9`) with dark/light `ThemeProvider` (`ThemeMode` stored under `localStorage`). |
| **Routing** | **React Router DOM `7.1.5`** in `src/app/router/AppRouter.tsx` with lazy code-split pages and layered guards: `ProtectedRoute` -> `SuperAdminGuard` (for `/admin/*`) or `TenantGuard` + `PermissionGuard` (for `/app/*`). |
| **State Management** | **Redux Toolkit `2.5.1`** + React Redux `9.2.0` (`src/app/store/index.ts`), registering 22 domain slices (`auth`, `tenant`, `employees`, `invitations`, `roles`, `settings`, `superAdmin`, `products`, `suppliers`, `customers`, `warehouses`, `inventory`, `purchasing`, `sales`, `fulfilment`, `billing`, `returns`, `finance`, `logistics`, `communications`, `automation`, `analytics`). |
| **API Client** | Centralized **Axios `1.7.9`** instance (`src/services/api/httpClient.ts`) configured with `baseURL = env.apiBaseUrl` (`http://localhost:8000/api/v1`), `withCredentials: true`, `X-Tenant-ID`, `X-CSRFToken`, `Authorization: Bearer` (when `memory` strategy), 401 refresh queue, and error normalization (`ApiError`). |
| **Forms & Validation** | **React Hook Form `7.54.2`** + **`@hookform/resolvers` `3.10.0`** + **Zod `3.24.2`** schemas per feature (`*.schemas.ts` / `utils/validators.ts`). |
| **Notifications & Icons** | **Sonner `2.0.1`** (`Toaster`) and **Lucide React `0.475.0`**. |
| **Reusable Components & Hooks** | Common UI kit (`DataTable`, `Modal`, `ConfirmDialog`, `Pagination`, `SearchInput`, `PageHeader`, `StatCard`, `PageSkeleton`, `EmptyState`, `AlertBanner`, `ErrorBoundary`, `PrintableDocumentModal`, `BusinessSwitcher`, `NotificationMenu`, `UserMenu`); core hooks: `useAuth`, `useTenant`, `usePermission`, `useAppDispatch`, `useAppSelector`. |

---

## 2. Complete Frontend Folder Structure (`frontend/src/`)

```text
frontend/src/
├── App.tsx                         # AppProviders + AppRouter root
├── main.tsx                        # React 19 createRoot mount
├── app/
│   ├── providers/                  # AppProviders (ErrorBoundary, Redux, SessionHydrator), ThemeProvider
│   ├── router/                     # AppRouter + ProtectedRoute, SuperAdminGuard, TenantGuard, PermissionGuard
│   └── store/                      # Redux store (22 slices) & typed hooks
├── components/
│   ├── common/                     # Breadcrumbs, Logo, PageHeader, PrintableDocumentModal, SearchInput, StatCard, ThemeToggle
│   ├── feedback/                   # AlertBanner, ErrorBoundary, PageSkeleton
│   ├── layout/                     # BusinessSwitcher, NotificationMenu, UserMenu
│   └── ui/                         # Avatar, Badge, Button, Card, Checkbox, ConfirmDialog, DropdownMenu, EmptyState, FormField, Input, Modal, Pagination, PasswordInput, RadioGroup, Select, Skeleton, Switch, Table, Tabs, Textarea, Tooltip
├── config/
│   ├── env.ts                      # VITE_API_MODE, VITE_API_BASE_URL, VITE_AUTH_TOKEN_STRATEGY
│   └── navigation.ts               # Sidebar nav groups + ROUTE_BREADCRUMBS + permission requirements
├── features/                       # 23 modular domain directories (pages, components, schemas, services, slice, types)
├── layouts/                        # AuthLayout, TenantSelectionLayout, WorkspaceLayout, SuperAdminLayout
├── lib/permissions.ts              # 18 permission categories, PermissionCode union, OWNER_PROTECTED_PERMISSIONS
├── services/
│   ├── api/                        # bootstrap.ts, endpoints.ts, httpClient.ts, tokenManager.ts
│   └── mock/                       # mockAdapter.ts, mockDb.ts, phase2–6 seeds/engines & handlers/*
├── types/                          # Core contracts (api, auth, employee, invitation, rbac, settings, superAdmin, tenant)
└── utils/                          # cn, csv, format, gst, money (DecimalString / MoneyMinor), validators
```

---

## 3. Six-Phase Module Inventory

| Phase | Feature Directories (`src/features/`) | Service Modules | Verified Scope |
| :--- | :--- | :--- | :--- |
| **Phase 1 — SaaS Foundation** | `auth`, `tenants`, `employees`, `invitations`, `roles`, `permissions`, `business-settings` | `authService`, `tenantService`, `employeeService`, `invitationService`, `roleService`, `permissionService`, `businessSettingsService` | Login/Register/Verify/Reset/Session lifecycle, 6-step business wizard, invitation lookup/accept/reject, workspace switching, 7 default + custom RBAC roles, permission matrix, branches, general/address/tax/regional/notification/account settings. |
| **Phase 2 — Business Operations** | `products`, `suppliers`, `customers`, `warehouses`, `inventory` | `productService`, `supplierService`, `customerService`, `warehouseService`, `inventoryService` | Products, variants, categories, brands, UoM & conversion rules; Suppliers & supplier-product pricing links; Customers, groups & price tiers; Warehouses & storage locations; Multi-warehouse stock overview, movements, adjustments, transfers, low stock, PR quick-raise, batches & expiry. |
| **Phase 3 — Purchasing & Sales** | `purchasing`, `sales`, `fulfilment`, `billing`, `returns` | `purchasingService`, `salesService`, `fulfilmentService`, `billingService`, `returnsService` | Requisitions (comments/approvals), supplier quotations & comparison, POs, GRNs; Sales quotations & SOs, credit limit overrides, stock reservations; Picking/Packing/Dispatch; Sales tax invoices (with partial discount/charge allocation), Purchase bills, AR/AP payments, Credit/Debit notes, Sales/Purchase returns, inspections & $0 replacement orders. |
| **Phase 4 — Finance & Accounting** | `finance` | `financeService` | Double-entry Chart of Accounts, open/soft-closed/closed Fiscal Periods, manual & automated Journals, General Ledger, Trial Balance, P&L, Balance Sheet, Indirect Cash Flow, AR/AP aging subledgers, Cash/Bank accounts, 1:1 Bank Reconciliation, Expense vouchers, GST ITC/Liability summary by tax regime. |
| **Phase 5 — Logistics & Automation** | `logistics`, `communications`, `automation` | `logisticsService`, `communicationsService`, `automationService` | Delivery tasks synced from dispatches, driver assignments, full/partial/failed/rescheduled/cancelled transitions, POD attachment contract, route optimization view; Communication history, mock WhatsApp/Email/SMS boundaries, consents, follow-ups; Event & scheduled automation rules, loop/idempotency tracking, retries & domain events. |
| **Phase 6 — Intelligence & Advanced SaaS** | `analytics`, `super-admin` | `analyticsService`, `superAdminService` | GL-backed Executive & Operational dashboards, product WAC profitability, deterministic demand run-rate forecasting & reorder planner, allowlisted Custom Report Builder, audited CSV/JSON exports & manual mock schedules, rule-based mock insights; Super Admin dashboard, plan entitlements, mock tenant billing, zero-PII tenant usage counts, integrations, audit logs. |

---

## 4. Mock API & Simulated Backend Inventory

All backend operations are currently intercepted in-memory when `VITE_API_MODE=mock` (`src/services/api/bootstrap.ts`):

- **Router & Core Mock (`src/services/mock/mockAdapter.ts`, `mockDb.ts`):** Handles Auth, Tenants, Branches, Notifications, Employees, Invitations, Roles, Permissions, Settings, and Phase 1 Super Admin. Uses `window.sessionStorage['vantix_mock_active_user_id']` for mock reload persistence and `referenceNumbers.ts` for sequence counters (`SO`, `PO`, `GRN`, `INV`, `BILL`, `JE`, `DLV`, `SCH`, `EXA`, etc.).
- **Phase 2 Mock (`phase2Seed.ts`, `phase2Handlers.ts`):** In-memory filtering/pagination (`items, total, page, pageSize, totalPages`), UoM conversion graph validation, category-in-use deletion locks, supplier-product links, and low-stock -> PR creation.
- **Phase 3 Mock (`phase3Seed.ts`, `phase3Handlers.ts`, `phase3InventoryOps.ts`, `handlers/purchaseMockHandlers.ts`, `handlers/salesMockHandlers.ts`, `handlers/fulfilmentMockHandlers.ts`, `handlers/billingMockHandlers.ts`, `handlers/returnsMockHandlers.ts`):** Simulates atomic GRN stock receipts, SO reservations, picking/packing/dispatch stock deductions, GST split (`utils/gst.ts`), partial invoicing, payment validation, and returns/replacements.
- **Phase 4 Mock (`phase4Seed.ts`, `phase4PostingEngine.ts`, `handlers/financeMockHandlers.ts`):** Executes full client-side double-entry journal engine, perpetual WAC (`getInventoryWacMinor`), control-account lock enforcement, period lock validation, derived P&L / Balance Sheet / Cash Flow / Trial Balance, and 1:1 bank matching.
- **Phase 5 Mock (`phase5Seed.ts`, `phase5AutomationEngine.ts`, `phase5CommsService.ts`, `handlers/phase5MockHandlers.ts`):** Simulates delivery state machine, in-memory PII payload redaction for messaging, mock WhatsApp/Email/SMS status logging (`isMockProvider: true`), synchronous domain event queue with depth guards, and mock scheduled automation runs.
- **Phase 6 Mock (`phase6Seed.ts`, `phase6AnalyticsEngine.ts`, `handlers/phase6MockHandlers.ts`):** Computes client-side executive & operational aggregations (`calculatedBy: 'mock_analytics_engine_client_side'`), deterministic run-rate forecasts (no ML), allowlisted custom reports (`MAX_CUSTOM_REPORT_ROWS = 1000`), rule-based insights (`isMockRuleInsight: true`), mock billing plan updates (`isMockBilling: true`), and audit logs.
- **Client-Side File & Document Simulations:**
  - Base64 `FileReader.readAsDataURL()` into JSON URL fields (`AccountSettingsSection`, `GeneralSettingsSection`, `CreateBusinessPage`, `ProductFormPage`).
  - Local attachment stub objects (`SupplierFormPage`: `SupplierAttachment`, `DeliveriesPage`: `mockStorageRef: "mock://pods/..."`).
  - Client-only `window.print()` via `PrintableDocumentModal` (no backend PDF generation/storage yet) and client-only CSV Blob downloads (`utils/csv.ts`).

---

## 5. Proposed Django REST Framework API Endpoint Mapping (`VITE_API_BASE_URL=/api/v1`)

> Detailed endpoint tables across Phases 1–6 already exist in [`frontend/docs/API_INTEGRATION.md`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/docs/API_INTEGRATION.md). Below is the verified mapping across all 23 frontend services plus the **newly required Supabase Storage file APIs**. All endpoints remain **Proposed (Currently Mock-Only)** until implemented in Django.

### A. Platform & Auth Services (`IsAuthenticated` / Public Auth / `IsPlatformSuperAdmin`)
| Service File | Frontend Methods | HTTP & Proposed Path | Auth & Tenant Scope | Query / Payload Notes |
| :--- | :--- | :--- | :--- | :--- |
| `authService.ts` | `login`, `register`, `verifyEmail`, `resendVerification`, `forgotPassword`, `resetPassword`, `logout`, `getSession`, `updateProfile`, `changePassword` | `POST /auth/login/`, `/register/`, `/verify-email/`, `/resend-verification/`, `/forgot-password/`, `/reset-password/`, `/logout/`, `/token/refresh/`, `/change-password/`; `GET /auth/me/`; `PATCH /auth/profile/` | Public for login/register/reset/verify; Authenticated user for `/me/`, `/profile/`, `/logout/`, `/change-password/` | Cookie-mode sets `HttpOnly` JWT + CSRF cookies; memory-mode returns short-lived `accessToken` + HttpOnly refresh cookie. |
| `tenantService.ts` (Root & Invitations) | `listMyBusinesses`, `createBusiness` | `GET /tenants/`, `POST /tenants/` | Authenticated user (no active tenant header required) | `POST /tenants/` provisions Tenant, Primary Branch, 7 System Roles, and Owner Membership transactionally. |
| `invitationService.ts` (Public Code) | `lookupByCode`, `acceptByCode`, `rejectByCode` | `GET /invitations/lookup/{code}/`, `POST /invitations/{code}/accept/`, `/reject/` | Lookup public/token-verified; accept/reject requires authenticated user matching invited email | Returns `membership` on accept so UI refreshes business switcher without re-login. |
| `superAdminService.ts` | `getMetrics`, `listBusinesses`, `getBusinessDetail`, `updateBusinessStatus`, `listUsers`, `listSubscriptions`, `listPlans`, `updatePlan`, `listTenantSubscriptions`, `updateTenantSubscription`, `listUsageMonitoring`, `listIntegrations`, `updateIntegration`, `listAuditLogs`, `getPlatformSettings`, `updatePlatformSettings` | `GET /platform/metrics/`, `GET /platform/businesses/`, `/businesses/{id}/`, `PATCH .../status/`, `GET /platform/users/`, `GET|PATCH /platform/plans/`, `/subscriptions/tenants/`, `GET /platform/usage/`, `GET|PATCH /platform/integrations/`, `GET /platform/audit-logs/`, `GET|PATCH /platform/settings/` | **`user.isPlatformAdmin === true` strictly (`403`)** | `/platform/usage/` must enforce strict zero-PII / zero-GL-line isolation (aggregate counts only). |

### B. Tenant-Scoped Services (`/tenants/{tenantId}/...` + `X-Tenant-ID` Header Verified Against Active `BusinessMembership`)
| Phase | Service File | Methods & Proposed Endpoint Prefixes | Paginated List Endpoints | Required Permission Family |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `tenantService.ts` | `GET|PATCH /tenants/{id}/`, `GET|POST|PATCH|DELETE /tenants/{id}/branches/`, `GET /notifications/`, `POST .../read/` | Flat lists | `business.view/update`, `branches.*`, Tenant member |
| **1** | `employeeService.ts`, `invitationService.ts` | `GET /employees/`, `GET|PATCH /employees/{id}/`, `PATCH .../status/`; `GET|POST /invitations/`, `POST .../{revoke\|resend}/` | `/employees/` (`PaginatedResponse`) | `employees.*`, `invitations.*` |
| **1** | `roleService.ts`, `permissionService.ts` | `GET|POST /roles/`, `PATCH|DELETE /roles/{id}/`, `POST /roles/{id}/duplicate/`, `GET /permissions/`, `PATCH /roles/{id}/permissions/` | Flat lists | `roles.*`, `roles.assign_permissions` |
| **1** | `businessSettingsService.ts` | `GET /settings/`, `PATCH /settings/{general\|address\|tax\|regional\|notifications}/` | Singleton resource | `settings.view`, `settings.update` |
| **2** | `productService.ts` | CRUD `/products/`, `POST /products/bulk-status/`, `/products/{id}/{suppliers\|activity}/`, CRUD `/categories/`, `/brands/`, `/units/` | `/products/` (`PaginatedResponse`) | `products.*` |
| **2** | `supplierService.ts` | CRUD `/suppliers/`, `GET|POST /suppliers/{id}/products/`, `DELETE .../products/{linkId}/` | `/suppliers/` (`PaginatedResponse`) | `suppliers.*` |
| **2** | `customerService.ts` | CRUD `/customers/`, `GET|POST /customer-groups/`, `PATCH /customer-groups/{id}/` | `/customers/` (`PaginatedResponse`) | `customers.*` |
| **2** | `warehouseService.ts` | CRUD `/warehouses/`, `GET|POST /storage-locations/`, `PATCH /storage-locations/{id}/` | `/warehouses/` (`PaginatedResponse`) | `warehouses.*` |
| **2** | `inventoryService.ts` | `GET /inventory/`, `/inventory/products/{id}/`, `/inventory/warehouses/{id}/`, `GET /movements/`, `POST /adjustments/`, `GET|POST /transfers/`, `PATCH .../status/`, `GET /low-stock/`, `GET|POST /requisitions/`, `GET|POST /batches/` | `/inventory/` (`StockOverviewResponse`), `/inventory/movements/` | `inventory.*` |
| **3** | `purchasingService.ts` | `GET /purchasing/dashboard/`, `/requisitions/`, `/quotations/`, `GET|POST|PATCH /orders/`, `POST .../{action}/`, `GET|POST /grns/`, `/bills/` | `/purchasing/requisitions/`, `/purchasing/orders/` | `purchases.*` |
| **3** | `salesService.ts` | `GET /sales/dashboard/`, `GET|POST /quotations/`, `GET|POST /orders/`, `GET /orders/{id}/`, `POST .../{action}/` | `/sales/orders/` (`PaginatedResponse`) | `sales.*` |
| **3** | `fulfilmentService.ts` | `GET /fulfilment/dashboard/`, `GET|POST /picking/`, `/packing/`, `/dispatches/`, `POST .../{action}/` | Flat arrays (candidate for pagination in Django) | `fulfilment.*` |
| **3** | `billingService.ts` | `GET|POST /billing/invoices/`, `POST .../invoices/{id}/{issue\|cancel\|payments}/`, `GET /payments/`, `GET /credit-notes/`, `GET /debit-notes/` | `/billing/invoices/` (`PaginatedResponse`) | `sales.manage_invoices`, `sales.record_payments`, `purchases.*`, `finance.*` |
| **3** | `returnsService.ts` | `GET|POST /returns/sales/`, `/returns/purchases/`, `GET /returns/replacements/`, `POST .../{action}/` | Flat arrays | `returns.*` |
| **4** | `financeService.ts` | `GET /finance/dashboard/`, `GET|POST|PATCH /accounts/`, `GET /periods/`, `POST /periods/{id}/{action}/`, `GET|POST /journals/`, `POST .../journals/{id}/{post\|reverse\|discard}/`, `GET /reports/{general-ledger\|trial-balance\|statements\|cash-flow}/`, `/subledgers/`, `/bank-accounts/`, `/reconciliation/lines/`, `POST .../reconciliation/lines/{id}/{match\|unmatch\|exclude}/`, `GET|POST /expenses/`, `POST .../expenses/{id}/{action}/`, `GET /tax/gst-summary/` | `/finance/journals/` (`PaginatedResponse`) | `finance.*` |
| **5** | `logisticsService.ts` | `GET|POST /logistics/deliveries/`, `/deliveries/{id}/{assign\|status\|complete}/`, `GET|POST /routes/`, `/routes/{id}/{action}/`, `GET /drivers/`, `GET /tracking/{ref}/` | Flat arrays | `logistics.*` |
| **5** | `communicationsService.ts` | `GET /communications/history/`, `POST /communications/send/`, `GET|PATCH /providers/`, `/consents/`, `GET /follow-ups/`, `POST .../follow-ups/{id}/{action}/` | Flat arrays (history needs pagination in prod) | `communications.*` |
| **5** | `automationService.ts` | `GET|POST|PATCH /automation/rules/`, `POST .../rules/{id}/toggle/`, `GET /executions/`, `POST .../executions/{id}/{retry\|cancel}/`, `GET /events/`, `POST /schedules/run/` | Flat arrays (executions/events need pagination in prod) | `automation.*` |
| **6** | `analyticsService.ts` | `GET /analytics/{executive\|operations\|forecasting\|insights\|exports}/`, `GET /analytics/reports/catalog/`, `POST /analytics/reports/{run\|export}/`, `GET|POST /analytics/scheduled-reports/`, `POST .../scheduled-reports/{id}/{toggle\|run-now}/` | Custom reports capped at `MAX_CUSTOM_REPORT_ROWS=1000` | `analytics.*` + per-dataset RBAC |

### C. Missing Django-Managed Supabase Storage Endpoints (To Add Before Cutover)
These endpoints **do not yet exist in `frontend/src/services/api/endpoints.ts`** and are required to replace base64 `FileReader` and mock attachment stubs:
- **Django-Mediated Upload (`multipart/form-data`):** `POST /api/v1/tenants/{tenant_id}/files/upload/` (validates tenant membership, RBAC, MIME, size, Pillow integrity -> uploads to `business-private` / `business-public` -> returns `StoredFile` metadata `id`, `category`, `storagePath`, optional `publicUrl` if `visibility === 'public'`).
- **Authorized Direct Upload Handshake (Optional Phase 2 optimization):** `POST /api/v1/tenants/{tenant_id}/files/signed-upload/` -> React uploads to signed URL -> `POST /api/v1/tenants/{tenant_id}/files/{file_id}/verify/`.
- **Private Signed Download / Preview URL:** `GET /api/v1/tenants/{tenant_id}/files/{file_id}/download-url/` (verifies caller's RBAC permission on associated business entity -> returns short-lived `{ signedUrl, expiresIn }`).
- **Attachment Delete:** `DELETE /api/v1/tenants/{tenant_id}/files/{file_id}/`.

---

## 6. Request & Response Contract Recommendations

1. **Standardize Pagination Envelope (`PaginatedResponse<T>` vs DRF):**
   - Frontend types and 10 services expect `{ items, total, page, pageSize, totalPages }` and send `?page=&pageSize=`.
   - **Recommendation:** Customize Django `StandardResultsSetPagination` (`server/shared/utilities/pagination.py`) to set `page_size_query_param = 'pageSize'` and return `{ items, total, page, pageSize, totalPages }` cleanly rather than refactoring every Redux slice and UI page. Also paginate growing logs (`/logistics/deliveries/`, `/communications/history/`, `/automation/executions/`, `/billing/credit-notes/`) once backend tables grow.
2. **Consistent Field Casing (`camelCase` vs `snake_case`):**
   - All frontend payloads, filters, and TS models use `camelCase` (`tenantId`, `unitPrice`, `taxRegistrationType`).
   - **Recommendation:** Configure `djangorestframework-camel-case` (`CamelCaseJSONRenderer` + `CamelCaseJSONParser` + query param camelCase->snake_case middleware) in Django DRF so Django ORM stays clean Python `snake_case` while matching 100% of frontend TypeScript interfaces.
3. **Monetary Serialization Consistency (`number` vs `DecimalString`):**
   - Phase 4 (`accounting.ts`) and Phase 6 (`analytics.ts`) strictly use fixed 2-decimal `DecimalString` (`"1250.50"`), whereas Phases 2–3 interfaces type prices/totals as `number` and [`formatCurrency(amount: number)`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/src/utils/format.ts#L36) calls `.toFixed(2)` assuming a JS `number`.
   - Django `COERCE_DECIMAL_TO_STRING = True` returns strings for every `DecimalField`.
   - **Recommendation:** Keep `DecimalField` as strings across accounting/finance endpoints, and either update `formatCurrency` + Phase 2/3 arithmetic helpers to accept `number | DecimalString` safely via `toMinorUnits` before switching `VITE_API_MODE=api`, or serialize Phase 2/3 read-only UI summaries consistently via tested boundary mappers.
4. **Idempotency Delivery (`Idempotency-Key` Header vs Body):**
   - Critical Phase 3/4/5 actions send `idempotencyKey` in JSON bodies (`CreateGrnPayload`, `CreateSalesInvoicePayload`, `RecordPaymentPayload`, `CompleteDeliveryPayload`).
   - **Recommendation:** Have Django middleware/mixins accept **both** `Idempotency-Key` header (already permitted in Django `CORS_ALLOW_HEADERS`) and fallback `body.idempotency_key`, backed by a PostgreSQL unique constraint `(tenant_id, endpoint, idempotency_key)`.
5. **Cancellation & Response Envelope:**
   - Endpoints currently unwrap direct entities/arrays without an `{ data, message }` wrapper (`ApiResponse<T>` in `src/types/api.ts` is unused at runtime). Keep DRF returning direct entity/paginated payloads + `{ code, message, fieldErrors }` errors (`server/shared/exceptions/handlers.py` already matches `ApiError`). Add optional `signal?: AbortSignal` parameter forwarding to `httpClient.ts` wrappers (`apiGet`, `apiPost`, etc.) for workspace switching & debounced searches.

---

## 7. Authentication Integration Requirements

- **Django Single Authority:** Keep Django + `djangorestframework-simplejwt` (already configured in `server/`) as the sole authentication authority. **Do not install `@supabase/supabase-js` or `@supabase/ssr` or create a second auth flow in React.**
- **Cookie + CSRF Strategy (Recommended Default):**
  - `httpClient.ts` sets `withCredentials: true` and injects `X-CSRFToken` from the `csrftoken` cookie on `POST`, `PUT`, `PATCH`, `DELETE`.
  - Django login/verify endpoints must emit `HttpOnly; SameSite=Lax` JWT access & refresh cookies alongside `ensure_csrf_cookie` (plus optional `accessToken` in body ONLY when client requests `memory` strategy).
- **401 Refresh & Cold-Start Bug Identified (`httpClient.ts:127`):**
  - On app bootstrap, [`SessionHydrator`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/src/app/providers/AppProviders.tsx#L22-L24) calls `GET /auth/me/`. In an unauthenticated browser, a real Django `401` on `/auth/me/` is **not** in `isAuthEndpoint` (`login`, `refresh`, `register` only), causing an unnecessary `POST /auth/token/refresh/` retry and dispatching `markSessionExpired()` right before `hydrateSession.rejected` resets state to `'unauthenticated'`.
  - **Fix Needed Before Cutover:** Exclude `/auth/me/`, `/auth/verify-email/`, `/auth/reset-password/`, and `/auth/forgot-password/` from automatic 401 refresh interception in `httpClient.ts`.
- **Login UX Alignment:** Remove or gate [`DemoCredentialsPanel`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/src/features/auth/components/DemoCredentialsPanel.tsx) behind `env.apiMode === 'mock'` before production Django cutover so demo passwords are never shown in live production builds. Note `LoginPage.tsx` uses `localStorage` only for `REMEMBERED_EMAIL_KEY` (no secrets).

---

## 8. Tenant & RBAC Integration Requirements

- **Workspace Switching & Header Scoping:**
  - [`BusinessSwitcher.tsx`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/src/components/layout/BusinessSwitcher.tsx) dispatches `switchTenantContext(tenantId)` (setting `tokenManager.setActiveTenantId(tenantId)` and storing tab hint `sessionStorage['vantix_active_tenant_id']`) + `fetchTenantContext(tenantId)` + resets tenant-scoped slices (`finance`, `logistics`, `communications`, `automation`, `analytics`, etc.). Verify **all** Phase 2 & 3 slices (`productSlice`, `supplierSlice`, `customerSlice`, `warehouseSlice`, `inventorySlice`, `purchasingSlice`, `salesSlice`, `fulfilmentSlice`, `billingSlice`, `returnsSlice`) also clear on `switchTenantContext` / `logoutUser.fulfilled` so stale tenant data cannot flash after switching!
  - Django must verify active `BusinessMembership(user, tenant_id)` matching BOTH URL `{tenant_id}` and `X-Tenant-ID` header (returning `403` on mismatch/suspended tenant).
- **RBAC Parity & Super Admin Isolation:**
  - Sync all 18 permission categories and codes in [`src/lib/permissions.ts`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/frontend/src/lib/permissions.ts) into seeded Django `PermissionDefinition` rows and protect `OWNER_PROTECTED_PERMISSIONS`.
  - **Error Code Consistency:** Reconcile `mockAdapter.ts:138` (`PLATFORM_ADMIN_REQUIRED`) with `phase6MockHandlers.ts:301` (`SUPER_ADMIN_REQUIRED`) to one canonical error code (`PLATFORM_ADMIN_REQUIRED`) in Django.
  - Client `PermissionGuard` & `RequirePermission` remain UX conveniences only; all authorization resides in DRF permission classes.

---

## 9. Supabase Storage Integration Requirements (Replacing Local Base64 & Mock Files)

- **Strict Architectural Separation:** React talks strictly to Django (`/api/v1/tenants/{tenant_id}/files/...`). Django signs and orchestrates Supabase Storage (`business-private` & `business-public`) using `SUPABASE_SERVICE_ROLE_KEY`. Zero Supabase SDK packages or keys may exist in `frontend/`.
- **Upload Use-Case Matrix:**

| Use Case | Current Frontend State | Target Django-Supabase Flow | Bucket / Visibility |
| :--- | :--- | :--- | :--- |
| **Product Images & Variants** | `ProductFormPage.tsx` uses `FileReader.readAsDataURL` (max 1 MB) into `imageUrl` | Replace Base64 with `POST /files/upload/` (`category='products'`); store `fileId` + render signed URL or public URL policy | `business-private` (or tenant-authorized signed URL) |
| **Brand Logos** | `BrandFormModal.tsx` takes manual string `logoUrl` | File upload input -> `category='brands'` -> public CDN URL | `business-public` |
| **Business Logo** | `CreateBusinessPage.tsx`, `GeneralSettingsSection.tsx` use `FileReader.readAsDataURL` | Upload after/with tenant creation -> `category='business_docs'` / `'brands'` | Private or explicit Public logo bucket |
| **Employee Avatars & Docs** | `AccountSettingsSection.tsx` uses `FileReader.readAsDataURL` -> `avatarUrl` | Upload via `POST /auth/avatar/` or `category='employees'` | `business-private` |
| **Supplier / Customer Docs** | `SupplierFormPage.tsx` pushes local stub objects (`SupplierAttachment`); Customers lack upload UI | Multi-file `FormData` upload -> `category='suppliers' \| 'customers'`, list + signed download links | `business-private` |
| **PO, GRN, Expense, Bank Statement, Invoice/Return Docs** | String array `attachments: string[]` (`mock` seed strings only); `PrintableDocumentModal` prints HTML | Multi-file upload via shared `<FileAttachmentUploader />` (`category='purchases'\|'invoices'\|'returns'\|'expenses'\|'bank_statements'`), plus backend-generated PDF download via signed URL | `business-private` |
| **Delivery Proof (POD)** | `DeliveriesPage.tsx` creates fake `mockStorageRef: "mock://pods/..."` | Real image/PDF upload (`category='deliveries'`) linked to `DeliveryTask` before `complete/` transition | `business-private` |
| **Exported Analytics Reports** | Synchronous CSV/JSON strings (`exportCustomReport`, `utils/csv.ts`) | Backend Celery exports write to `category='reports'` in `business-private`; UI fetches short-lived signed download URL from `ExportAuditRecord` | `business-private` |

- **Frontend Upload Component & `httpClient` Requirements:**
  1. Support multipart `FormData` in `httpClient.ts` (`apiUpload` helper clearing `'Content-Type': 'application/json'` and exposing `onUploadProgress`).
  2. Client-side pre-validation matching server limits (`constants.py`: JPEG/PNG/WEBP/PDF/CSV/XLSX allowlist, no SVG, size limits).
  3. Multi-file queue with per-file progress bar, inline `FieldError` recovery, authenticated preview thumbnail (via signed download URL or local `URL.createObjectURL` before submit, **never** Base64 strings sent inside JSON!), and secure `Blob`/signed-URL download without persisting files locally on Django.

---

## 10. Frontend Integration Risks & Critical Issues Summary

1. **CRITICAL — `httpClient.ts` Static `mockAdapter` Import Bundles All Mock Data in `api` Mode:** `bootstrap.ts` statically imports `mockAdapter.ts`, causing Vite to emit `mock-adapter` (~513 kB) into builds even when `VITE_API_MODE=api`. Refactor `bootstrap.ts` to dynamic `await import(...)` before production build.
2. **CRITICAL — `GET /auth/me/` 401 Intercepted as Token Refresh Failure:** Unauthenticated app loads call `/auth/me/`, hitting `httpClient.ts` 401 refresh interceptor and transiently firing `markSessionExpired()`.
3. **HIGH — `PaginatedResponse` vs DRF Envelope & Query Param Mismatch:** 10 paginated services read `{ items, total, page, pageSize, totalPages }` while stock DRF uses `{ count, next, previous, results }` and `page_size`.
4. **HIGH — `camelCase` vs `snake_case` Wire Format Mismatch:** Every frontend endpoint expects `camelCase` JSON keys and query params (`dateFrom`, `warehouseId`, `pageSize`).
5. **HIGH — Monetary Type Split (`number` vs `DecimalString`) + `formatCurrency` Coupling:** Enabling Django `COERCE_DECIMAL_TO_STRING = True` will break Phase 2/3 components that add numbers directly or pass string decimals into `formatCurrency(amount: number)` without numeric conversion or Decimal adapters.
6. **HIGH — Base64 Data URLs & Mock File Stubs in 6 Modules:** `FileReader.readAsDataURL` and `mockStorageRef` cannot persist safely in Supabase PostgreSQL / Supabase Storage.
7. **MEDIUM — `httpClient.ts` Hardcoded `Content-Type: application/json` & Missing `AbortSignal`:** Blocks binary `FormData` uploads unless overridden cleanly, and fast business switching or filter changes cannot cancel in-flight requests.
8. **MEDIUM — Error Code Drift & Slice Reset Verification:** Mock handlers emit both `PLATFORM_ADMIN_REQUIRED` and `SUPER_ADMIN_REQUIRED`; Phase 2/3 Redux slices should be audited for explicit reset handlers on `switchTenantContext` / `logoutUser`.

---

## 11. Dependencies & Architectural Recommendations

- **No New Auth/Supabase Packages Needed in Frontend:** Do **not** install `@supabase/supabase-js` or `@supabase/ssr` in `frontend/package.json`. Existing `axios`, `@reduxjs/toolkit`, `react-hook-form`, `zod`, `react-router-dom`, and `sonner` remain completely sufficient.
- **Recommended Backend Package Additions (`server/`):** Install `djangorestframework-camel-case` (for seamless `camelCase` API JSON <-> Python `snake_case` ORM compatibility) when starting endpoint integration.
- **Recommended Lightweight Frontend Prep (Separate Targeted Task):**
  1. Fix `isAuthEndpoint` exclusion list in `httpClient.ts` (add `/auth/me/`, `/auth/verify-email/`, `/auth/reset-password/`).
  2. Add `apiUpload` (`FormData` + `onUploadProgress`), `AbortSignal` support, and `apiDownload` helper to `httpClient.ts`.
  3. Make `bootstrapApiClient()` dynamically import `mockAdapter.ts` only when `env.apiMode === 'mock'`.
  4. Harden `formatCurrency` to safely parse `number | DecimalString` and verify Phase 2/3 slice reset on `switchTenantContext`.
  5. Build one shared `<FileUploadField />` component + `fileService.ts` talking to Django's `/tenants/{tenant_id}/files/` Supabase Storage APIs.

---

## 12. Recommended Backend Implementation Order

1. **Task 03 — Custom User (`accounts.User`), Auth, Tenancy & Initial Migrations (`server/`):** Configure Supabase `.env`, run first clean migrations (`accounts`, `tenancy`, `core.StoredFile`), implement cookie/memory SimpleJWT auth (`/auth/*`), multi-business memberships, RBAC permissions, and tenant isolation middleware.
2. **Task 04 — Django-Managed Supabase Storage File API (`apps.core` / `files`):** Expose upload, signed-upload handshake + verification, authorized private signed download URLs, and deletion endpoints aligned with `shared/storage/service.py`.
3. **Task 05 — Phase 1 Parity APIs & Frontend Auth/Tenant Cutover:** Complete Branches, Employees, Invitations, Roles/Permissions, Business Settings, and test `VITE_API_MODE=api` end-to-end across Auth + Business Switching + Team Management.
4. **Task 06 — Phase 2 Operations & Inventory Core:** Products/Variants/Categories/Brands/Units, Suppliers/Customers/Groups, Warehouses/Locations, and Inventory Stocks/Movements/Batches.
5. **Task 07 — Phase 3 Purchasing, Sales, Fulfilment, Billing & Returns:** Atomic PostgreSQL `SELECT FOR UPDATE` stock reservations, GRN WAC updates, tax invoices, bills, payments, credit/debit notes, and PDF document generation stored in Supabase Storage.
6. **Task 08 — Phase 4 Double-Entry Accounting & GST:** Chart of accounts, fiscal periods, immutable journals, GL/Trial Balance/Statements, AR/AP reconciliation, bank reconciliation, and GST reports.
7. **Task 09 — Phase 5 Logistics, Celery Automation & Phase 6 Analytics/Super Admin:** Async Celery tasks (exports, schedules, notifications), webhook relays, indexed SQL analytics endpoints, and Super Admin governance.
8. **Task 10 — Separate Node.js + Socket.IO Realtime Service:** Live inventory/order/delivery notifications subscribing to Redis/Django events.
