# Vantix Wholesale OS — Phase 1 Django REST API Integration Specification

> **Status**: Proposed frontend integration contracts for Phase 1. The frontend currently communicates with `src/services/mock/mockAdapter.ts` through the centralized Axios client (`src/services/api/httpClient.ts`). Switching `VITE_API_MODE=api` and configuring `VITE_API_BASE_URL` routes all service modules directly to the Django backend without changing UI or Redux code.

---

## 1. Transport, Security & Multi-Tenancy Conventions

### Base URL & Versioning
```text
VITE_API_BASE_URL=https://api.example.com/api/v1
```

### Authentication & Token Strategy
- **Recommended Strategy (`VITE_AUTH_TOKEN_STRATEGY=cookie`)**:
  - Django issues `HttpOnly; Secure; SameSite=Lax` access and refresh cookies on `/auth/login/` and `/auth/verify-email/`.
  - Frontend configures `withCredentials: true` on `httpClient` and reads Django's `csrftoken` cookie into the `X-CSRFToken` request header on `POST`, `PUT`, `PATCH`, and `DELETE` requests.
  - No JWT or refresh secret is ever written to `localStorage` or `sessionStorage`.
- **Alternative Strategy (`VITE_AUTH_TOKEN_STRATEGY=memory`)**:
  - `/auth/login/` returns a short-lived `accessToken` stored strictly in memory (`src/services/api/tokenManager.ts`), while the refresh token remains in an `HttpOnly` cookie.
  - On `401 Unauthorized`, the Axios interceptor queues in-flight requests, calls `POST /auth/token/refresh/`, and replays queued requests. If refresh fails, the user is routed to `/session-expired`.

### Tenant Context Isolation
- Tenant-scoped routes use explicit `/tenants/{tenant_id}/...` paths.
- `httpClient` also attaches `X-Tenant-ID: <activeTenantId>` when a business workspace is active.
- **Backend Responsibility**: Django middleware/permissions must verify that the authenticated user holds an `active` membership in `{tenant_id}`, enforce role-level permissions server-side, and scope every ORM queryset strictly by `tenant_id`.

### Standard Error Payload
```json
{
  "code": "PERMISSION_DENIED",
  "message": "Human-readable explanation of the error.",
  "fieldErrors": {
    "email": "Email is already registered"
  }
}
```

---

## 2. Authentication Endpoints (`authService`)

| Method | Endpoint | Purpose | Request Payload | Response Payload |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/auth/register/` | Register platform user account | `{ fullName, email, phone, password, confirmPassword, acceptTerms }` | `{ user, verificationRequired, message }` |
| `POST` | `/auth/verify-email/` | Verify account email via OTP/code | `{ email, code }` | `{ user, accessToken? }` |
| `POST` | `/auth/resend-verification/` | Re-send verification code | `{ email }` | `{ message }` |
| `POST` | `/auth/login/` | Authenticate user | `{ email, password, rememberMe }` | `{ user, accessToken? }` |
| `POST` | `/auth/logout/` | Revoke refresh cookie/session | `{}` | `{ success: true }` |
| `POST` | `/auth/token/refresh/` | Rotate access token | Cookie-backed | `{ accessToken? }` |
| `GET` | `/auth/me/` | Hydrate user & tenant memberships | `—` | `{ user, memberships: UserBusinessMembership[] }` |
| `PATCH` | `/auth/profile/` | Update personal profile | `{ fullName, phone, avatarUrl? }` | `User` |
| `POST` | `/auth/change-password/` | Change authenticated user password | `{ currentPassword, newPassword, confirmPassword }` | `{ message }` |
| `POST` | `/auth/forgot-password/` | Trigger password reset email | `{ email }` | `{ message }` |
| `POST` | `/auth/reset-password/` | Complete password reset | `{ token, password, confirmPassword }` | `{ message }` |

---

## 3. Multi-Tenant & Branch Endpoints (`tenantService`)

| Method | Endpoint | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/tenants/` | Authenticated User | List businesses the user belongs to (`UserBusinessMembership[]`). |
| `POST` | `/tenants/` | Authenticated User | 6-step onboarding creation; provisions default 7 roles, primary branch, and assigns creator as Business Owner. |
| `GET` | `/tenants/{tenant_id}/` | `business.view` | Retrieve active business profile, address, tax registration, and counts. |
| `GET` | `/tenants/{tenant_id}/branches/` | `branches.view` | List branches for the active business. |
| `POST` | `/tenants/{tenant_id}/branches/` | `branches.create` | Create a new branch (`BranchPayload`). |
| `PATCH` | `/tenants/{tenant_id}/branches/{branch_id}/` | `branches.update` / `branches.manage` | Edit branch details or set `isPrimary: true`. |
| `DELETE` | `/tenants/{tenant_id}/branches/{branch_id}/` | `branches.delete` | Remove a non-primary branch. |
| `GET` | `/tenants/{tenant_id}/notifications/` | Tenant Member | List notifications scoped to `{tenant_id}`. |
| `POST` | `/tenants/{tenant_id}/notifications/{id}/read/` | Tenant Member | Mark notification as read. |

### `POST /tenants/` Request Body
```json
{
  "name": "Apex FMCG Distributors Pvt Ltd",
  "businessType": "Wholesale Distributor",
  "category": "FMCG & Consumer Goods",
  "description": "Regional wholesale distributor...",
  "logoUrl": "https://...",
  "email": "operations@apexwholesale.in",
  "phone": "+91 22 4890 1200",
  "website": "https://apexwholesale.in",
  "contactPerson": "Aarav Mehta",
  "addressLine1": "Plot 42, MIDC Logistics Park",
  "addressLine2": "Phase II",
  "city": "Mumbai",
  "state": "Maharashtra",
  "country": "India",
  "postalCode": "400093",
  "gstin": "27AABCA1234F1Z5",
  "pan": "AABCA1234F",
  "registrationNumber": "U51909MH2020PTC341290",
  "currency": "INR",
  "timezone": "Asia/Kolkata",
  "financialYearStart": "April",
  "dateFormat": "DD/MM/YYYY"
}
```

---

## 4. Employees & Invitations (`employeeService`, `invitationService`)

### Employees
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/employees/` | `employees.view` | Query params: `search`, `roleId`, `department`, `status`, `page`, `pageSize`. Returns `PaginatedResponse<Employee>`. |
| `GET` | `/tenants/{tenant_id}/employees/{employee_id}/` | `employees.view` | Fetch individual employee details. |
| `PATCH` | `/tenants/{tenant_id}/employees/{employee_id}/` | `employees.update` | Payload: `{ fullName, phone, department, roleId, branchName? }`. Prevent demoting sole active owner. |
| `PATCH` | `/tenants/{tenant_id}/employees/{employee_id}/status/` | `employees.deactivate` | Payload: `{ status: "active" \| "inactive" }`. Block deactivating owner. |

### Invitations
| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/invitations/lookup/{code}/` | Authenticated User | Preview invitation details; backend checks whether authenticated user's email matches private invite. |
| `POST` | `/invitations/{code}/accept/` | Authenticated User | Accepts pending invite, creates `Employee` membership, returns `{ invitation, membership }`. |
| `POST` | `/invitations/{code}/reject/` | Authenticated User | Declines pending invite. |
| `GET` | `/tenants/{tenant_id}/invitations/` | `invitations.view` | List tenant invitations (`pending`, `accepted`, `expired`, `revoked`). |
| `POST` | `/tenants/{tenant_id}/invitations/` | `invitations.create` | Payload: `{ inviteeName, inviteeEmail, inviteePhone, department, roleId, message? }`. |
| `POST` | `/tenants/{tenant_id}/invitations/{id}/revoke/` | `invitations.revoke` | Cancels a pending invitation. |
| `POST` | `/tenants/{tenant_id}/invitations/{id}/resend/` | `invitations.create` | Extends expiry & triggers email dispatch. |

---

## 5. Roles & Permissions (`roleService`, `permissionService`)

| Method | Endpoint | Permission | Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/roles/` | `roles.view` | List system + custom roles (`Role[]`). |
| `POST` | `/tenants/{tenant_id}/roles/` | `roles.create` | Create custom role `{ name, description, permissions? }`. |
| `PATCH` | `/tenants/{tenant_id}/roles/{role_id}/` | `roles.update` | Update role `{ name, description }`. Protect owner role name. |
| `POST` | `/tenants/{tenant_id}/roles/{role_id}/duplicate/` | `roles.create` | Clone role permissions into a new custom role. |
| `DELETE` | `/tenants/{tenant_id}/roles/{role_id}/` | `roles.delete` | Reject if `isSystem` or `employeeCount > 0`. |
| `GET` | `/tenants/{tenant_id}/permissions/` | `roles.view` | Returns matrix catalog (`categories`, `rows`, `allCodes`, `ownerProtectedCodes`). |
| `PATCH` | `/tenants/{tenant_id}/roles/{role_id}/permissions/` | `roles.assign_permissions` | Payload: `{ roleId, permissions: PermissionCode[] }`. Reject stripping protected owner privileges. |

---

## 6. Business Settings (`businessSettingsService`)

| Method | Endpoint | Permission | Payload |
| :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/settings/` | `settings.view` | Returns full `BusinessSettings` object. |
| `PATCH` | `/tenants/{tenant_id}/settings/general/` | `settings.update` | `{ name, logoUrl?, description, category, email, phone, website? }` |
| `PATCH` | `/tenants/{tenant_id}/settings/address/` | `settings.update` | `{ addressLine1, addressLine2?, city, state, country, postalCode }` |
| `PATCH` | `/tenants/{tenant_id}/settings/tax/` | `settings.update` | `{ taxRegistrationType, gstin?, pan?, registrationNumber? }` |
| `PATCH` | `/tenants/{tenant_id}/settings/regional/` | `settings.update` | `{ currency, timezone, dateFormat, timeFormat, financialYearStart }` |
| `PATCH` | `/tenants/{tenant_id}/settings/notifications/` | `settings.update` | `{ emailNotifications, inAppNotifications, orderNotifications, paymentNotifications, employeeNotifications, systemNotifications }` |

---

## 7. SaaS Platform Admin Endpoints (`superAdminService`)

All `/platform/*` endpoints must enforce `user.is_platform_admin === True` (Django `IsPlatformAdmin` permission class) and remain strictly isolated from tenant memberships.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/platform/metrics/` | SaaS platform KPI summary. |
| `GET` | `/platform/businesses/` | List all onboarded businesses across the platform. |
| `GET` | `/platform/businesses/{tenant_id}/` | Detailed inspection (`tenant`, `owner`, `branches`). |
| `PATCH` | `/platform/businesses/{tenant_id}/status/` | Suspend or reactivate tenant (`{ status }`). |
| `GET` | `/platform/users/` | Global SaaS user list with business membership counts. |
| `GET` | `/platform/subscriptions/` | Read-only subscription plan tier summary (Phase 1 placeholder). |
| `GET` / `PATCH` | `/platform/settings/` | Read or update platform-wide configuration. |

---

## 8. Remaining Backend Integration Checklist

1. Configure Django CORS (`django-cors-headers`) with `CORS_ALLOW_CREDENTIALS = True` and allowed frontend origins.
2. Implement `HttpOnly` cookie JWT authentication (e.g. `djangorestframework-simplejwt` with cookie middleware) + CSRF protection.
3. Implement Django `TenantMembershipMiddleware` and DRF `HasTenantPermission` permission classes matching `PermissionCode` identifiers in `src/lib/permissions.ts`.
4. Connect Celery/SMTP/SES background worker for email verification codes, password reset emails, and employee invitation links.
5. Add object storage (S3/R2) pre-signed upload endpoint for business logos and user profile avatars instead of base64 data URLs.
6. Implement audit logging on role mutations, employee deactivation, and tenant suspension.


---

# Phase 2 — Business Operations API Integration Contracts

All Phase 2 business operation endpoints are strictly tenant-scoped under `/api/v1/tenants/{tenant_id}/...`, enforce `X-Tenant-ID`, validate active tenant membership, and require the module-level RBAC permission listed below.

---

## 9. Product Management Endpoints (`productService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/products/` | `products.view` | Query: `search`, `categoryId`, `brandId`, `status`, `stockFilter`, `sortBy`, `page`, `pageSize` | `PaginatedResponse<Product>` |
| `POST` | `/tenants/{tenant_id}/products/` | `products.create` | `CreateProductPayload` (unique `sku` & optional `barcode` per tenant, optional `openingStock` + `openingWarehouseId`) | `Product` |
| `GET` | `/tenants/{tenant_id}/products/{product_id}/` | `products.view` | `—` | `Product` (with derived `totalAvailableStock`) |
| `PATCH` | `/tenants/{tenant_id}/products/{product_id}/` | `products.update` | `UpdateProductPayload` | `Product` |
| `DELETE` | `/tenants/{tenant_id}/products/{product_id}/` | `products.delete` | `—` (Blocked if active warehouse stock > 0) | `{ success: true }` |
| `POST` | `/tenants/{tenant_id}/products/bulk-status/` | `products.update` | `{ productIds: string[], status: "active" \| "inactive" \| "archived" }` | `{ updatedCount: number }` |
| `GET` | `/tenants/{tenant_id}/products/{product_id}/suppliers/` | `products.view` | `—` | `SupplierProductLink[]` |
| `GET` | `/tenants/{tenant_id}/products/{product_id}/activity/` | `products.view` | `—` | `ProductActivity[]` |
| `GET` | `/tenants/{tenant_id}/categories/` | `products.view` | `—` | `ProductCategory[]` |
| `POST` | `/tenants/{tenant_id}/categories/` | `products.create` | `{ name, parentId?, description, imageUrl?, status }` | `ProductCategory` |
| `PATCH` | `/tenants/{tenant_id}/categories/{category_id}/` | `products.update` | `{ name, parentId?, description, imageUrl?, status }` | `ProductCategory` |
| `DELETE` | `/tenants/{tenant_id}/categories/{category_id}/` | `products.delete` | `—` (Blocked if products or subcategories depend on it) | `{ success: true }` |
| `GET` | `/tenants/{tenant_id}/brands/` | `products.view` | `—` | `ProductBrand[]` |
| `POST` | `/tenants/{tenant_id}/brands/` | `products.create` | `{ name, description, logoUrl?, status }` | `ProductBrand` |
| `PATCH` | `/tenants/{tenant_id}/brands/{brand_id}/` | `products.update` | `{ name, description, logoUrl?, status }` | `ProductBrand` |
| `DELETE` | `/tenants/{tenant_id}/brands/{brand_id}/` | `products.delete` | `—` (Blocked if products reference brand) | `{ success: true }` |
| `GET` | `/tenants/{tenant_id}/units/` | `products.view` | `—` | `UnitOfMeasurement[]` |
| `POST` | `/tenants/{tenant_id}/units/` | `products.create` | `{ name, shortName, baseUnitId?, conversionFactor, isActive }` | `UnitOfMeasurement` |
| `PATCH` | `/tenants/{tenant_id}/units/{unit_id}/` | `products.update` | `{ name, shortName, baseUnitId?, conversionFactor, isActive }` | `UnitOfMeasurement` |

---

## 10. Supplier Management Endpoints (`supplierService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/suppliers/` | `suppliers.view` | Query: `search`, `category`, `status`, `sortBy`, `page`, `pageSize` | `PaginatedResponse<Supplier>` |
| `POST` | `/tenants/{tenant_id}/suppliers/` | `suppliers.create` | `SupplierPayload` (unique `code` per tenant) | `Supplier` |
| `GET` | `/tenants/{tenant_id}/suppliers/{supplier_id}/` | `suppliers.view` | `—` | `Supplier` |
| `PATCH` | `/tenants/{tenant_id}/suppliers/{supplier_id}/` | `suppliers.update` | `Partial<SupplierPayload>` | `Supplier` |
| `DELETE` | `/tenants/{tenant_id}/suppliers/{supplier_id}/` | `suppliers.delete` | `—` | `{ success: true }` |
| `GET` | `/tenants/{tenant_id}/suppliers/{supplier_id}/products/` | `suppliers.view` | `—` | `SupplierProductLink[]` |
| `POST` | `/tenants/{tenant_id}/suppliers/{supplier_id}/products/` | `suppliers.update` | `{ productId, supplierProductCode, purchasePrice, minOrderQuantity, leadTimeDays, isPreferred }` | `SupplierProductLink` |
| `DELETE` | `/tenants/{tenant_id}/suppliers/{supplier_id}/products/{link_id}/` | `suppliers.update` | `—` | `{ success: true }` |

---

## 11. Customer Management Endpoints (`customerService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/customers/` | `customers.view` | Query: `search`, `groupId`, `customerType`, `status`, `sortBy`, `page`, `pageSize` | `PaginatedResponse<Customer>` |
| `POST` | `/tenants/{tenant_id}/customers/` | `customers.create` | `CustomerPayload` (unique `code` per tenant, `billingAddress`, `shippingSameAsBilling`, `productDiscounts`) | `Customer` |
| `GET` | `/tenants/{tenant_id}/customers/{customer_id}/` | `customers.view` | `—` | `Customer` |
| `PATCH` | `/tenants/{tenant_id}/customers/{customer_id}/` | `customers.update` | `Partial<CustomerPayload>` | `Customer` |
| `DELETE` | `/tenants/{tenant_id}/customers/{customer_id}/` | `customers.delete` | `—` | `{ success: true }` |
| `GET` | `/tenants/{tenant_id}/customer-groups/` | `customers.view` | `—` | `CustomerGroup[]` |
| `POST` | `/tenants/{tenant_id}/customer-groups/` | `customers.create` | `{ name, description, defaultPriceLevel, defaultDiscountPercent, status }` | `CustomerGroup` |
| `PATCH` | `/tenants/{tenant_id}/customer-groups/{group_id}/` | `customers.update` | `{ name, description, defaultPriceLevel, defaultDiscountPercent, status }` | `CustomerGroup` |

---

## 12. Warehouse & Storage Location Endpoints (`warehouseService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/warehouses/` | `warehouses.view` | Query: `search`, `type`, `status`, `sortBy`, `page`, `pageSize` | `PaginatedResponse<Warehouse>` |
| `POST` | `/tenants/{tenant_id}/warehouses/` | `warehouses.create` | `WarehousePayload` (unique `code` per tenant; single default warehouse enforced) | `Warehouse` |
| `GET` | `/tenants/{tenant_id}/warehouses/{warehouse_id}/` | `warehouses.view` | `—` | `Warehouse` |
| `PATCH` | `/tenants/{tenant_id}/warehouses/{warehouse_id}/` | `warehouses.update` | `Partial<WarehousePayload>` | `Warehouse` |
| `DELETE` | `/tenants/{tenant_id}/warehouses/{warehouse_id}/` | `warehouses.delete` | `—` (Blocked for default warehouse or warehouses with stock > 0) | `{ success: true }` |
| `GET` | `/tenants/{tenant_id}/storage-locations/` | `warehouses.view` | Query: `warehouseId`, `search` | `StorageLocation[]` |
| `POST` | `/tenants/{tenant_id}/storage-locations/` | `warehouses.manage_locations` | `{ warehouseId, parentId, level ("zone" \| "rack" \| "shelf" \| "bin"), name, code, capacityNotes?, status }` | `StorageLocation` |
| `PATCH` | `/tenants/{tenant_id}/storage-locations/{location_id}/` | `warehouses.manage_locations` | `{ name?, capacityNotes?, status? }` | `StorageLocation` |

---

## 13. Inventory Management Endpoints (`inventoryService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/inventory/` | `inventory.view` | Query: `search`, `productId`, `warehouseId`, `categoryId`, `stockStatus`, `sortBy`, `page`, `pageSize` | `{ metrics: InventorySummaryMetrics, items: InventoryStockView[], total, page, pageSize, totalPages }` |
| `GET` | `/tenants/{tenant_id}/inventory/products/{product_id}/` | `products.view` | `—` | `InventoryStockView[]` |
| `GET` | `/tenants/{tenant_id}/inventory/warehouses/{warehouse_id}/` | `warehouses.view` | `—` | `InventoryStockView[]` |
| `GET` | `/tenants/{tenant_id}/inventory/movements/` | `inventory.view_movements` | Query: `search`, `productId`, `warehouseId`, `movementType`, `dateFrom`, `dateTo`, `page`, `pageSize` | `PaginatedResponse<StockMovement>` |
| `POST` | `/tenants/{tenant_id}/inventory/adjustments/` | `inventory.adjust` | `{ warehouseId, locationId?, productId, variantId?, countedPhysicalQuantity, damagedDelta?, reason, notes? }` | `{ stock: InventoryStockView, movement: StockMovement }` |
| `GET` | `/tenants/{tenant_id}/inventory/transfers/` | `inventory.view` | `—` | `StockTransfer[]` |
| `POST` | `/tenants/{tenant_id}/inventory/transfers/` | `inventory.transfer` | `{ sourceWarehouseId, destinationWarehouseId, productId, variantId?, sourceLocationId?, destinationLocationId?, quantity, notes?, initialStatus }` | `StockTransfer` |
| `PATCH` | `/tenants/{tenant_id}/inventory/transfers/{transfer_id}/status/` | `inventory.transfer` or `inventory.approve_transfer` | `{ status: "pending" \| "approved" \| "in_transit" \| "completed" \| "cancelled" }` | `StockTransfer` |
| `GET` | `/tenants/{tenant_id}/inventory/low-stock/` | `inventory.view` | Query: `warehouseId`, `search` | `LowStockItem[]` |
| `GET` | `/tenants/{tenant_id}/inventory/requisitions/` | `inventory.view` | `—` | `PurchaseRequisition[]` |
| `POST` | `/tenants/{tenant_id}/inventory/requisitions/` | `inventory.create_requisition` | `{ productId, warehouseId, requestedQuantity, notes? }` | `PurchaseRequisition` |
| `GET` | `/tenants/{tenant_id}/inventory/batches/` | `inventory.view` | Query: `productId`, `warehouseId`, `status`, `expiringWithinDays`, `warningThresholdDays` | `InventoryBatch[]` |
| `POST` | `/tenants/{tenant_id}/inventory/batches/` | `inventory.manage_batches` | `{ productId, batchNumber, warehouseId, locationId?, manufacturingDate?, expiryDate?, quantity, supplierId?, allocationStrategy }` | `InventoryBatch` |

### Server-Side Integrity Rules Expected in Django
1. Unique constraints scoped to `tenant_id`: `(tenant_id, sku)`, `(tenant_id, barcode)`, `(tenant_id, supplier_code)`, `(tenant_id, customer_code)`, `(tenant_id, warehouse_code)`, `(warehouse_id, location_code)`.
2. `SELECT FOR UPDATE` transactional locking on stock adjustments and transfer completion (`status = 'completed'`) to prevent negative stock or double-completion race conditions.
3. Append-only `StockMovement` model prohibiting `UPDATE` / `DELETE` API mutations.
4. `totalQuantity` computed dynamically (`availableQuantity + reservedQuantity + damagedQuantity`) via model property or serializer annotation rather than an independently editable DB column.


---

## 14. Purchase Management Endpoints (`purchasingService`)

All procurement transactions are scoped by `tenant_id` and preserve strict separation between financial commitment (PO), physical stock admission (GRN), and accounts payable (Purchase Bill).

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/purchasing/dashboard/` | `purchases.view` | Query: `supplierId`, `dateFrom`, `dateTo` | `PurchaseDashboardMetrics` |
| `GET` | `/tenants/{tenant_id}/purchasing/requisitions/` | `purchases.view` | Query: `search`, `status`, `priority`, `page`, `pageSize` | `PaginatedResponse<PurchaseRequisitionRecord>` |
| `POST` | `/tenants/{tenant_id}/purchasing/requisitions/` | `purchases.create_requisition` | `CreateRequisitionPayload` | `PurchaseRequisitionRecord` |
| `POST` | `/tenants/{tenant_id}/purchasing/requisitions/{req_id}/{action}/` | `purchases.create_requisition` / `approve_requisition` / `create_order` | `action` in `submit \| approve \| reject \| cancel \| comments \| convert-to-po` | Updated `PurchaseRequisitionRecord` or `{ requisition, purchaseOrder }` |
| `GET` | `/tenants/{tenant_id}/purchasing/quotations/` | `purchases.view` | Query: `search`, `status` | `SupplierQuotation[]` |
| `POST` | `/tenants/{tenant_id}/purchasing/quotations/` | `purchases.manage_quotations` | `CreateSupplierQuotationPayload` | `SupplierQuotation` |
| `POST` | `/tenants/{tenant_id}/purchasing/quotations/{sq_id}/{action}/` | `purchases.manage_quotations` / `create_order` | `action` in `accept \| reject \| convert-to-po` | `SupplierQuotation` or `{ quotation, purchaseOrder }` |
| `GET` | `/tenants/{tenant_id}/purchasing/orders/` | `purchases.view` | Query: `search`, `supplierId`, `warehouseId`, `status`, `dateFrom`, `dateTo`, `page`, `pageSize` | `PaginatedResponse<PurchaseOrder>` |
| `POST` | `/tenants/{tenant_id}/purchasing/orders/` | `purchases.create_order` | `CreatePurchaseOrderPayload` | `PurchaseOrder` |
| `GET` | `/tenants/{tenant_id}/purchasing/orders/{po_id}/` | `purchases.view` | `—` | `{ order: PurchaseOrder, grns: GoodsReceiptNote[], bills: PurchaseBill[] }` |
| `PATCH` | `/tenants/{tenant_id}/purchasing/orders/{po_id}/` | `purchases.create_order` | `CreatePurchaseOrderPayload` (blocked if received/closed/cancelled) | `PurchaseOrder` |
| `POST` | `/tenants/{tenant_id}/purchasing/orders/{po_id}/{action}/` | Role-mapped `purchases.*` | `action` in `submit \| approve \| reject \| send \| confirm \| update-delivery-date \| cancel` | `PurchaseOrder` |
| `GET` | `/tenants/{tenant_id}/purchasing/grns/` | `purchases.view` | Query: `purchaseOrderId`, `search` | `GoodsReceiptNote[]` |
| `POST` | `/tenants/{tenant_id}/purchasing/grns/` | `purchases.receive_goods` | `CreateGrnPayload` (includes optional `idempotencyKey`) | `GoodsReceiptNote` |

### Server-Side Integrity Rules Expected in Django (Purchasing & GRN)
1. **Atomic GRN Posting**: Posting a GRN executes inside a single `transaction.atomic()` block that acquires `SELECT FOR UPDATE` on `InventoryStock` and `PurchaseOrderItem` rows, prevents over-receipt (`previouslyReceived + accepted <= ordered`), ensures idempotency (`stockPosted = True` / idempotency token), increments `availableQuantity` by `acceptedQuantity` only, emits `StockMovement` (`Stock In`), and optionally records `InventoryBatch`.
2. **Purchase Orders Never Inflate Stock**: Creating, approving, or sending a PO never mutates inventory balances.

---

## 15. Sales Management & Reservation Endpoints (`salesService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/sales/dashboard/` | `sales.view` | Query: `dateFrom`, `dateTo` | `SalesDashboardMetrics` |
| `GET` | `/tenants/{tenant_id}/sales/quotations/` | `sales.view` | Query: `search`, `status` | `SalesQuotation[]` |
| `POST` | `/tenants/{tenant_id}/sales/quotations/` | `sales.create_quotation` | `CreateSalesQuotationPayload` | `SalesQuotation` |
| `POST` | `/tenants/{tenant_id}/sales/quotations/{quo_id}/{action}/` | `sales.create_quotation` / `create_order` | `action` in `send \| accept \| reject \| duplicate \| convert-to-order` | `SalesQuotation` or `{ quotation, order }` |
| `GET` | `/tenants/{tenant_id}/sales/orders/` | `sales.view` | Query: `search`, `customerId`, `warehouseId`, `status`, `paymentStatus`, `dateFrom`, `dateTo`, `page`, `pageSize` | `PaginatedResponse<SalesOrder>` |
| `POST` | `/tenants/{tenant_id}/sales/orders/` | `sales.create_order` | `CreateSalesOrderPayload` | `SalesOrder` |
| `GET` | `/tenants/{tenant_id}/sales/orders/{order_id}/` | `sales.view` | `—` | `{ order, customer, invoices, dispatches, pickingLists, packingRecords, payments }` |
| `POST` | `/tenants/{tenant_id}/sales/orders/{order_id}/{action}/` | `confirm_order` / `cancel_order` / `approve_discount` | `action` in `confirm \| cancel \| approve-credit` | `SalesOrder` |

### Server-Side Integrity Rules Expected in Django (Sales & Stock Reservation)
1. **Reservation Mechanics**: Confirming a Sales Order transitions `availableQuantity -= reserved` and `reservedQuantity += reserved` without changing physical stock (`available + reserved + damaged`). Duplicate confirmation/reservation is rejected (`409 Conflict`).
2. **Minimum Selling Price & Credit Limit**: Net unit price violations (`netPrice < product.minSellingPrice`) and credit limit breaches require `sales.approve_discount`.
3. **Pre-Dispatch Cancellation**: Cancelling an order with zero dispatches releases un-dispatched `reservedQuantity` back to `availableQuantity`.

---

## 16. Order Fulfilment Endpoints (`fulfilmentService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/fulfilment/dashboard/` | `fulfilment.view` | `—` | `FulfilmentDashboardMetrics` |
| `GET` | `/tenants/{tenant_id}/fulfilment/picking/` | `fulfilment.view` | Query: `status` | `PickingList[]` |
| `POST` | `/tenants/{tenant_id}/fulfilment/picking/` | `fulfilment.assign_picking` | `{ salesOrderId, assignedEmployeeId?, notes? }` | `PickingList` |
| `POST` | `/tenants/{tenant_id}/fulfilment/picking/{pick_id}/{action}/` | `assign_picking` / `perform_picking` | `action` in `assign \| update-item \| complete` | `PickingList` |
| `GET` | `/tenants/{tenant_id}/fulfilment/packing/` | `fulfilment.view` | `—` | `PackingRecord[]` |
| `POST` | `/tenants/{tenant_id}/fulfilment/packing/` | `fulfilment.manage_packing` | `{ pickingListId, packingDate, notes?, packages[] }` | `PackingRecord` |
| `GET` | `/tenants/{tenant_id}/fulfilment/dispatches/` | `fulfilment.view` | Query: `status` | `DispatchRecord[]` |
| `POST` | `/tenants/{tenant_id}/fulfilment/dispatches/` | `fulfilment.prepare_dispatch` | `{ salesOrderId, packingRecordId?, deliveryEmployeeId?, transporterName?, vehicleNumber?, trackingReference?, dispatchDate, deliveryNotes?, items[] }` | `DispatchRecord` |
| `POST` | `/tenants/{tenant_id}/fulfilment/dispatches/{dsp_id}/{action}/` | `fulfilment.dispatch_orders` | `action` in `dispatch \| deliver` | `DispatchRecord` |

### Server-Side Dispatch Posting Invariants
- Picking quantities cannot exceed required quantities; packing quantities cannot exceed picked quantities; dispatch quantities cannot exceed packed un-dispatched quantities or reserved quantities.
- `POST .../dispatches/{id}/dispatch/` decrements `reservedQuantity` and emits append-only `Stock Out` movements **once only** (`stockDeducted` atomic guard).

---

## 17. Billing, GST Invoicing & Payments Endpoints (`billingService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/billing/invoices/` | `sales.view` | Query: `search`, `status`, `customerId`, `page`, `pageSize` | `PaginatedResponse<SalesInvoice>` |
| `POST` | `/tenants/{tenant_id}/billing/invoices/` | `sales.manage_invoices` | `CreateSalesInvoicePayload` (prevents duplicate invoicing beyond `quantity - invoicedQuantity`) | `SalesInvoice` |
| `GET` | `/tenants/{tenant_id}/billing/invoices/{inv_id}/` | `sales.view` | `—` | `{ invoice, payments, creditNotes }` |
| `POST` | `/tenants/{tenant_id}/billing/invoices/{inv_id}/{action}/` | `manage_invoices` / `record_payments` | `action` in `issue \| cancel \| payments` (`RecordPaymentPayload` when `payments`) | `SalesInvoice` or `{ invoice, payment }` |
| `GET` | `/tenants/{tenant_id}/purchasing/bills/` | `purchases.view` | Query: `search`, `status` | `PurchaseBill[]` |
| `POST` | `/tenants/{tenant_id}/purchasing/bills/` | `purchases.manage_bills` | `CreatePurchaseBillPayload` (never modifies inventory; supports `idempotencyKey`) | `PurchaseBill` |
| `POST` | `/tenants/{tenant_id}/purchasing/bills/{bill_id}/cancel/` | `purchases.manage_bills` | Reverses posted GL entry (blocked if paid or debited) & frees linked GRNs | `PurchaseBill` |
| `POST` | `/tenants/{tenant_id}/purchasing/bills/{bill_id}/payments/` | `purchases.record_payments` | `RecordPaymentPayload` (includes `paymentAccountId` & `idempotencyKey`) | `{ bill, payment }` |
| `GET` | `/tenants/{tenant_id}/billing/payments/` | `sales.view \| purchases.view \| finance.view \| finance.view_subledgers` | Query: `direction`, `documentId` | `PaymentRecord[]` |
| `GET` | `/tenants/{tenant_id}/billing/credit-notes/` | `returns.view \| finance.view_subledgers \| sales.view` | `—` | `CreditNote[]` |
| `GET` | `/tenants/{tenant_id}/billing/debit-notes/` | `returns.view \| finance.view_subledgers \| purchases.view` | `—` | `DebitNote[]` |

---

## 18. Returns & Replacements Endpoints (`returnsService`)

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/returns/sales/` | `returns.view` | Query: `status`, `search` | `SalesReturn[]` |
| `POST` | `/tenants/{tenant_id}/returns/sales/` | `returns.create` | `CreateSalesReturnPayload` (validates `<= dispatched - previouslyReturned`) | `SalesReturn` |
| `POST` | `/tenants/{tenant_id}/returns/sales/{sr_id}/{action}/` | Role-mapped `returns.*` | `action` in `submit \| approve \| reject \| inspect-process \| create-replacement` | `SalesReturn` / `{ salesReturn, creditNote, replacement, salesOrder }` |
| `GET` | `/tenants/{tenant_id}/returns/purchases/` | `returns.view` | Query: `status` | `PurchaseReturn[]` |
| `POST` | `/tenants/{tenant_id}/returns/purchases/` | `returns.create` | `CreatePurchaseReturnPayload` (validates `<= received - previouslyReturned`) | `PurchaseReturn` |
| `POST` | `/tenants/{tenant_id}/returns/purchases/{prn_id}/{action}/` | `returns.approve` / `returns.process` | `action` in `approve \| dispatch \| complete \| cancel` | `PurchaseReturn` / `{ purchaseReturn, debitNote }` |
| `GET` | `/tenants/{tenant_id}/returns/replacements/` | `returns.view` | `—` | `ReplacementOrder[]` |

---

## 19. Finance & Accounting Endpoints (`financeService`)

All Phase 4 monetary boundaries serialize exact 2-decimal strings (`"1250.50"`) alongside integer minor units (`MoneyMinor`), and derive all account balances, Trial Balance, General Ledger, P&L, Balance Sheet, Indirect Cash Flow Statement, and AR/AP control totals strictly from posted journal entries (`status: 'posted' | 'reversed'`).

| Method | Endpoint | Permission | Query Params / Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/finance/dashboard/` | `finance.view` | `—` | `FinanceDashboardMetrics` |
| `GET` | `/tenants/{tenant_id}/finance/accounts/` | `finance.view \| manage_accounts \| view_journals \| view_expenses` | Query: `type`, `search`, `activeOnly` | `LedgerAccountBalanceView[]` |
| `POST` | `/tenants/{tenant_id}/finance/accounts/` | `finance.manage_accounts` | `CreateLedgerAccountPayload` | `LedgerAccountBalanceView` |
| `PATCH` | `/tenants/{tenant_id}/finance/accounts/{account_id}/` | `finance.manage_accounts` | `UpdateLedgerAccountPayload` (blocks system account deactivation / non-zero deactivation) | `LedgerAccountBalanceView` |
| `GET` | `/tenants/{tenant_id}/finance/periods/` | `finance.view_periods \| finance.view` | `—` | `FiscalPeriod[]` |
| `POST` | `/tenants/{tenant_id}/finance/periods/{period_id}/{action}/` | `finance.manage_periods` | `action` in `soft-close \| close \| reopen`, `{ notes? }` | `FiscalPeriod` |
| `GET` | `/tenants/{tenant_id}/finance/journals/` | `finance.view_journals \| finance.view` | Query: `search`, `status`, `sourceEventType`, `periodId`, `dateFrom`, `dateTo`, `page`, `pageSize` | `PaginatedResponse<JournalEntry>` |
| `POST` | `/tenants/{tenant_id}/finance/journals/` | `finance.create_journal` (+ `post_journal` / `manage_periods` if posting/override) | `CreateManualJournalPayload` (supports optional `idempotencyKey`) | `JournalEntry` |
| `GET` | `/tenants/{tenant_id}/finance/journals/{journal_id}/` | `finance.view_journals \| finance.view` | `—` | `JournalEntry` |
| `POST` | `/tenants/{tenant_id}/finance/journals/{journal_id}/{action}/` | `post_journal \| reverse_journal \| create_journal` | `action` in `post \| reverse \| discard` | `JournalEntry` / `{ original, reversal }` |
| `GET` | `/tenants/{tenant_id}/finance/reports/general-ledger/` | `finance.view_journals \| finance.view_reports` | Query: `accountId`, `dateFrom`, `dateTo`, `search` | `GeneralLedgerResponse` |
| `GET` | `/tenants/{tenant_id}/finance/reports/trial-balance/` | `finance.view_reports` | Query: `asOfDate`, `periodId` | `TrialBalanceReport` |
| `GET` | `/tenants/{tenant_id}/finance/reports/statements/` | `finance.view_reports` | Query: `dateFrom`, `dateTo` | `FinancialStatementsReport` (P&amp;L, Balance Sheet &amp; Cash Flow) |
| `GET` | `/tenants/{tenant_id}/finance/reports/cash-flow/` | `finance.view_reports` | Query: `dateFrom`, `dateTo` | `CashFlowStatementReport` |
| `GET` | `/tenants/{tenant_id}/finance/subledgers/` | `finance.view_subledgers` | Query: `type` (`receivable \| payable`), `asOfDate` | `SubledgerSummaryReport` |
| `GET` | `/tenants/{tenant_id}/finance/bank-accounts/` | `finance.manage_bank_accounts \| finance.view \| record_payments` | `—` | `CashBankAccount[]` |
| `POST` | `/tenants/{tenant_id}/finance/bank-accounts/` | `finance.manage_bank_accounts` | `CreateCashBankAccountPayload` | `CashBankAccount` |
| `PATCH` | `/tenants/{tenant_id}/finance/bank-accounts/{account_id}/` | `finance.manage_bank_accounts` | `Partial<CashBankAccount>` | `CashBankAccount` |
| `GET` | `/tenants/{tenant_id}/finance/reconciliation/lines/` | `finance.reconcile \| finance.view` | Query: `bankAccountId` | `{ lines: BankStatementLine[], candidateJournals: JournalEntry[] }` (excludes already-matched journals) |
| `POST` | `/tenants/{tenant_id}/finance/reconciliation/lines/` | `finance.reconcile` | `CreateStatementLinePayload` | `BankStatementLine` |
| `POST` | `/tenants/{tenant_id}/finance/reconciliation/lines/{line_id}/{action}/` | `finance.reconcile` | `action` in `match \| unmatch \| exclude` (rejects already-reconciled lines `409 STATEMENT_LINE_ALREADY_RECONCILED` &amp; duplicate journal matches `409 JOURNAL_ALREADY_MATCHED`) | `BankStatementLine` |
| `GET` | `/tenants/{tenant_id}/finance/expenses/` | `finance.view_expenses \| finance.view` | Query: `status`, `search` | `ExpenseVoucher[]` |
| `POST` | `/tenants/{tenant_id}/finance/expenses/` | `finance.manage_expenses` (+ `approve_expenses` if `postImmediately`) | `CreateExpenseVoucherPayload` (supports optional `idempotencyKey`, validates `supplierId` &amp; tax regime) | `ExpenseVoucher` |
| `POST` | `/tenants/{tenant_id}/finance/expenses/{expense_id}/{action}/` | `approve_expenses \| manage_expenses` | `action` in `approve \| post \| cancel` | `ExpenseVoucher` |
| `GET` | `/tenants/{tenant_id}/finance/tax/gst-summary/` | `finance.view_tax_reports` | Query: `dateFrom`, `dateTo` | `GstTaxReport` |

### Server-Side Accounting Invariants Required in Django
1. **Double-Entry & Decimal Precision**: Persist ledger amounts in PostgreSQL `NUMERIC(18, 2)` or integer minor units (`bigint`). Reject any posted journal where `SUM(debit) != SUM(credit)` or `SUM(debit) <= 0`.
2. **Immutability & Reversals**: Posted journals cannot be edited or deleted (`409 JOURNAL_IMMUTABLE`). Corrections must emit a linked reversal journal (`reversed_by_journal_id`) inside an open fiscal period.
3. **Idempotent Subledger & Voucher Posting**: Enforce a database unique constraint on `(tenant_id, idempotency_key)` across all event sources (`sales_invoice:{id}`, `grn:{id}`, `purchase_bill:{id}`, `payment:{id}`, `dispatch_cogs:{id}`, `credit_note:{id}`, `debit_note:{id}`, `expense:{id}` / client-supplied expense or manual journal keys, `reversal:{id}`).
4. **Fiscal Period Locking**: Enforce `status` (`open`, `soft_closed`, `closed`) inside the atomic transaction boundary for both manual journals and automated operational postings (invoices, GRNs, bills, payments, dispatches, returns, stock adjustments).
5. **Control Account Protection**: Reject manual journal lines targeting system control accounts (`allowDirectPosting: false`, such as AR 1200, AP 2100, Inventory 1300, GRNI 2110, Output/Input GST) so subledgers and GL control accounts never diverge.
6. **Bank Reconciliation Integrity**: Enforce unique 1:1 matching per bank statement line and per posted cash/bank journal (`STATEMENT_LINE_ALREADY_RECONCILED` / `JOURNAL_ALREADY_MATCHED`) with exact minor-unit deposit (`Dr`) and withdrawal (`Cr`) validation.
7. **Perpetual WAC Valuation & Subledger Consistency**:
   - Accepted GRN receipts update Weighted Average Cost (`WAC`) before incrementing physical quantities; dispatches (`COGS`) and stock adjustments post at applicable WAC; inventory valuation covers **physical sellable units (`available + reserved`)** to match `Inventory Asset 1300`. Seeded opening balances reflect initial catalog purchase cost baseline because pre-go-live historical PO layers are not present.
   - Credit/Debit Notes cap invoice/bill allocation at `outstandingAmount` (`appliedAmount`) and retain excess as `unappliedAmount` so `AR Control (1200)` / `AP Control (2100)` always tie exactly to Customer/Supplier subledgers.
8. **Tax Registration Regime Rules**:
   - `Regular GST`: Claims recoverable Input CGST/SGST/IGST ITC (`1410`/`1420`/`1430`) and posts Output CGST/SGST/IGST (`2210`/`2220`/`2230`).
   - `Composition Scheme`: Non-ITC vendor purchase tax is absorbed into cost/expense (`5400`/expense); zero ITC claimed.
   - `Unregistered`: No Output GST liability or Input ITC claimed.
   - `VAT / International`: Indian GST filing & accounts (`1410–1430`, `2210–2230`) are disallowed/deferred until international VAT rules are implemented.

---

## 20. Logistics, Communications & Automation Endpoints (Phase 5)

All Phase 5 records are strictly tenant-scoped. Delivery operations extend existing Fulfilment `DispatchRecord` shipments without re-posting inventory deductions or Phase 4 COGS/Revenue GL journals. External messaging adapters (`whatsapp`, `email`, `sms`) are **mock boundaries only** (`isMockProvider: true`, `deliveryStatus: 'mock_sent' | 'skipped' | 'failed'`) until connected to Django backend Celery workers and external provider webhooks.

### Logistics & Delivery (`logisticsService`)
| Method | Endpoint | Permission | Request / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/logistics/deliveries/` | `logistics.view` | Query: `status`, `assignedEmployeeId`, `search` | `DeliveryTask[]` |
| `POST` | `/tenants/{tenant_id}/logistics/deliveries/` | `logistics.assign_driver` | `CreateDeliveryTaskPayload` (`dispatchId`, optional `assignedEmployeeId`, `idempotencyKey`) | `DeliveryTask` |
| `GET` | `/tenants/{tenant_id}/logistics/deliveries/{delivery_id}/` | `logistics.view` | `—` | `DeliveryTask` |
| `POST` | `/tenants/{tenant_id}/logistics/deliveries/{delivery_id}/assign/` | `logistics.assign_driver` | `AssignDeliveryDriverPayload` (`employeeId` verified active in tenant) | `DeliveryTask` |
| `POST` | `/tenants/{tenant_id}/logistics/deliveries/{delivery_id}/status/` | `logistics.update_delivery` | `FailOrRescheduleDeliveryPayload` (`out_for_delivery \| failed \| reschedule \| cancel`) | `DeliveryTask` |
| `POST` | `/tenants/{tenant_id}/logistics/deliveries/{delivery_id}/complete/` | `logistics.update_delivery` | `CompleteDeliveryPayload` (`full \| partial`, POD metadata + mock attachment ref, `idempotencyKey`) | `DeliveryTask` (syncs `DispatchRecord` &amp; `SalesOrder`) |
| `GET` | `/tenants/{tenant_id}/logistics/routes/` | `logistics.view` | `—` | `DeliveryRoute[]` |
| `POST` | `/tenants/{tenant_id}/logistics/routes/` | `logistics.manage_routes` | `CreateRoutePayload` (tenant-verified stops) | `DeliveryRoute` |
| `POST` | `/tenants/{tenant_id}/logistics/routes/{route_id}/{action}/` | `logistics.manage_routes` | `action` in `start \| complete \| cancel` | `DeliveryRoute` |
| `GET` | `/tenants/{tenant_id}/logistics/drivers/` | `logistics.view` | `—` | `DeliveryStaffSummary[]` |
| `GET` | `/tenants/{tenant_id}/logistics/tracking/{tracking_ref}/` | `logistics.view` | Matches `shipmentNumber`, `deliveryNumber`, `trackingReference`, or `orderNumber` | `{ shipmentNumber, status, checkpoints }` |

### Communications & Mock Providers (`communicationsService`)
| Method | Endpoint | Permission | Request / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/communications/history/` | `communications.view` | Query: `channel`, `recipientType`, `status`, `search` | `CommunicationLog[]` |
| `POST` | `/tenants/{tenant_id}/communications/send/` | `communications.send` | `SendCommunicationPayload` (sanitizes sensitive tax/auth fields; respects consent &amp; preferences; supports `idempotencyKey`) | `CommunicationLog` |
| `GET` | `/tenants/{tenant_id}/communications/providers/` | `communications.view` | `—` | `CommunicationChannelProviderConfig[]` (`isMockProvider: true`) |
| `PATCH` | `/tenants/{tenant_id}/communications/providers/{channel}/` | `communications.manage_providers` | `UpdateProviderConfigPayload` | `CommunicationChannelProviderConfig` |
| `GET` / `PATCH` | `/tenants/{tenant_id}/communications/consents/` | `communications.view` / `manage_providers` | `UpdateConsentPayload` (email/sms/whatsapp opt-in toggles) | `RecipientChannelConsent` / list |
| `GET` / `POST` | `/tenants/{tenant_id}/communications/follow-ups/` | `communications.view` / `communications.send` | `action` in `complete \| dismiss` on `/{task_id}/{action}/` | `CustomerFollowUpTask` |

### Domain Events & Automation (`automationService`)
| Method | Endpoint | Permission | Request / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/tenants/{tenant_id}/automation/rules/` | `automation.view` / `manage_rules` | `CreateAutomationRulePayload` (`event \| scheduled`) | `AutomationRule` / list |
| `PATCH` | `/tenants/{tenant_id}/automation/rules/{rule_id}/` | `automation.manage_rules` | `Partial<CreateAutomationRulePayload>` | `AutomationRule` |
| `POST` | `/tenants/{tenant_id}/automation/rules/{rule_id}/toggle/` | `automation.manage_rules` | `—` | `AutomationRule` |
| `GET` | `/tenants/{tenant_id}/automation/executions/` | `automation.view` | Query: `status`, `triggerMode`, `search` | `AutomationExecution[]` |
| `POST` | `/tenants/{tenant_id}/automation/executions/{execution_id}/{action}/` | `automation.retry_execution` | `action` in `retry \| cancel` | `AutomationExecution` |
| `GET` | `/tenants/{tenant_id}/automation/events/` | `automation.view` | `—` | `DomainEventRecord[]` (Phase 6-ready correlation IDs &amp; redacted payloads) |
| `POST` | `/tenants/{tenant_id}/automation/schedules/run/` | `automation.manage_rules` | `RunScheduledAutomationPayload` (`asOfDate?`, `ruleId?`) | `{ evaluationsRun, executionsCreated, executions }` |

### Backend Worker & Provider Contracts Required in Django
1. **Transactional Outbox & Celery Workers**: Operational commits (`sales_order.confirmed`, `grn.posted`, `dispatch.dispatched`, `delivery.completed`, `inventory.low_stock`) must write `DomainEvent` records inside the DB transaction (`django.db.transaction.on_commit`) and hand off execution to Celery workers with durable unique constraints on `(tenant_id, idempotency_key)` and recursion depth/cycle guards.
2. **Real Messaging Providers & Webhooks**: WhatsApp Cloud API, SMTP/SES Email, and DLT SMS credentials must be encrypted server-side (never stored in browser state). Inbound webhook callbacks must update `CommunicationLog.deliveryStatus` (`queued -> sent -> delivered | failed`) and recipient STOP/opt-out states.
3. **POD Media Storage**: `DeliveryProofAttachment` references (`fileName`, `mimeType`, `mockStorageRef`) must map to short-lived pre-signed object storage URLs (S3/GCS) with tenant prefix isolation rather than public blobs.

---

## 21. Intelligence, Analytics & Advanced Super Admin Endpoints (Phase 6)

All tenant analytics endpoints are strictly tenant-scoped (`/tenants/{tenant_id}/analytics/*`), enforce both module-level `analytics.*` permissions and per-dataset domain permissions (`sales.view`, `purchases.view`, `inventory.view`, `logistics.view`, `finance.view`), and return fixed-precision `DecimalString` financial totals derived from posted Phase 4 journals (`JournalEntry.status === 'posted'`) and perpetual WAC inventory rather than editable summary totals.

### Tenant Analytics & Forecasting (`analyticsService`)
| Method | Endpoint | Permission | Request / Query | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/tenants/{tenant_id}/analytics/executive/` | `analytics.view_executive` | Query: `dateFrom`, `dateTo` | `ExecutiveAnalyticsOverview` (GL revenue/margin/balances, booked SO/PO totals, delivery & automation rates, top rule-based insights) |
| `GET` | `/tenants/{tenant_id}/analytics/operations/` | `analytics.view_executive` | Query: `dateFrom`, `dateTo` | `OperationsAnalyticsBundle` (`sales`, `purchasing`, `inventory`, `warehousePerformance`, `customers`, `suppliers`, `financial`, `profitability`) |
| `GET` | `/tenants/{tenant_id}/analytics/forecasting/` | `analytics.view_forecasting` | Query: `asOfDate`, `lookbackDays`, `targetCoverDays` | `DemandInventoryForecastReport` (deterministic run-rate & reorder recommendations) |
| `GET` | `/tenants/{tenant_id}/analytics/reports/catalog/` | `analytics.build_reports \| export_reports` | `—` | `CustomReportCatalog` (`maxExportRows: 1000`, `datasets[]` filtered by caller's dataset RBAC permissions) |
| `POST` | `/tenants/{tenant_id}/analytics/reports/run/` | `analytics.build_reports` + dataset `requiredPermission` | `CustomReportRunRequest` (`dataset`, allowlisted `columns[]`, filters) | `CustomReportRunResponse` (`400 INVALID_REPORT_FIELD` on unallowlisted fields; `403 DATASET_PERMISSION_DENIED`) |
| `POST` | `/tenants/{tenant_id}/analytics/reports/export/` | `analytics.export_reports` + dataset `requiredPermission` | `ExportReportPayload` (`csv \| json` + `CustomReportRunRequest`) | `{ audit: ExportAuditRecord, filename, mimeType, rowCount, truncatedToLimit, content }` |
| `GET` | `/tenants/{tenant_id}/analytics/exports/` | `analytics.export_reports` | `—` | `ExportAuditRecord[]` |
| `GET` / `POST` | `/tenants/{tenant_id}/analytics/scheduled-reports/` | `analytics.export_reports` + dataset `requiredPermission` | `CreateScheduledReportPayload` (`frequency`, `scheduleTime`, `timezone`, allowlisted columns) | `ScheduledReportDefinition` / list |
| `POST` | `/tenants/{tenant_id}/analytics/scheduled-reports/{id}/{action}/` | `analytics.export_reports` | `action` in `toggle \| run-now` | `{ schedule, exportAudit? }` (`run-now` manually triggers mock export audit creation) |
| `GET` | `/tenants/{tenant_id}/analytics/insights/` | `analytics.view_insights \| view_executive` | Query: `dateFrom`, `dateTo` | `BusinessInsightItem[]` (`isMockRuleInsight: true`, explicit `ruleBasis` &amp; `supportingMetrics[]`) |

### Super Admin Platform Governance (`superAdminService`)
All `/platform/*` routes require `user.isPlatformAdmin === true` (`403 SUPER_ADMIN_REQUIRED` otherwise) and write immutable audit entries to `PlatformAuditLogEntry` on mutations.

| Method | Endpoint | Request / Query | Response & Privacy Boundary |
| :--- | :--- | :--- | :--- |
| `GET` / `PATCH` | `/platform/plans/` & `/platform/plans/{plan_id}/` | `Partial<SubscriptionPlanOverview>` (`monthlyPriceLabel`, limits, `enabledFeatures[]`, `isActive`) | `SubscriptionPlanOverview` / list (`isMockBilling: true`) |
| `GET` / `PATCH` | `/platform/subscriptions/tenants/` & `/{tenant_id}/` | `Partial<TenantSubscriptionRecord>` (`planName`, `billingStatus`, `billingCycle`) | `TenantSubscriptionRecord` (`isMockBilling: true`, syncs tenant `planName`) |
| `GET` | `/platform/usage/` | `—` | `PlatformTenantUsageRow[]` (**Zero PII / Zero financial values**: aggregate counts & timestamps only) |
| `GET` / `PATCH` | `/platform/integrations/` & `/{integration_key}/` | `{ status: 'mock_active' \| 'not_connected' \| 'maintenance' }` | `PlatformIntegrationItem` (`isMockIntegration: true`) |
| `GET` | `/platform/audit-logs/` | Query: `search`, `status` | `PlatformAuditLogEntry[]` |

### Production Backend Requirements Deferred Beyond Phase 6 Mock APIs
1. **Materialized OLAP / Indexed SQL Aggregations**: Compute financial, sales, purchasing, and warehouse KPIs server-side in PostgreSQL views/read replicas scoped by `tenant_id`, using exact `Decimal` columns instead of in-browser array scans.
2. **ML Demand Forecasting vs Deterministic Run-Rate**: Phase 6 ships ONLY deterministic run-rate math (`observedOutwardUnits / lookbackDays`, floored to `0`, capped by single-month seeded history marked `low_limited_history` / `insufficient_history`). Multi-quarter seasonality, supplier lead-time distributions, and ML models require a backend forecasting pipeline once multi-month data accumulates.
3. **LLM / AI Insights Gateway**: Phase 6 insights are deterministic rule evaluations (`evaluateDeterministicInsights`). Connecting a real generative assistant requires a server-side redacted analytics context builder (never passing raw cross-tenant rows or customer PII).
4. **Async Export & Durable Scheduled Reports**: `MAX_CUSTOM_REPORT_ROWS = 1000` synchronous exports and manual `run-now` mock triggers must move to Celery Beat cron workers writing expiring pre-signed S3/GCS files and audited `ExportAudit` rows.
5. **Payment Gateway & Tenant Plan Enforcement Middleware**: `isMockBilling` plan tiers and `billingStatus` transitions (`active_mock`, `trial_mock`, `past_due_mock`, `suspended`) must connect to Stripe/Razorpay webhooks and enforce `maxEmployeesLimit` / `enabledFeatures` server-side across all tenant endpoints.
6. **Immutable Append-Only Audit Store**: `PlatformAuditLogEntry` records must be persisted in an append-only table with correlation IDs and IP/user-agent forensic context.
