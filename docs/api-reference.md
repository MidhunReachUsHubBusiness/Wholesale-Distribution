# Vantix Wholesale OS — API Endpoint Reference

All API endpoints are mounted under `/api/v1/` and communicate in `camelCase` JSON via `djangorestframework-camel-case`. OpenAPI 3.0 schema validation runs cleanly with `python manage.py spectacular --validate --fail-on-warn`.

## 1. Authentication & Core Storage

| Module | Endpoints | Auth / Permission |
|---|---|---|
| Auth | `POST /auth/register/`, `/auth/login/`, `/auth/logout/`, `/auth/token/refresh/`, `/auth/verify-email/`, `/auth/resend-verification/`, `/auth/forgot-password/`, `/auth/reset-password/`, `GET /auth/me/`, `PATCH /auth/profile/`, `POST /auth/change-password/`, `POST /auth/avatar/` | Public / `IsAuthenticated` |
| Invitations (User) | `GET /invitations/lookup/`, `POST /invitations/accept/`, `/invitations/reject/` | `IsAuthenticated` |
| Files (Supabase) | `POST /tenants/{id}/files/upload/`, `/tenants/{id}/files/sign-upload/`, `/tenants/{id}/files/{fileId}/verify/`, `GET /tenants/{id}/files/{fileId}/download-url/`, `DELETE /tenants/{id}/files/{fileId}/` | `HasActiveTenantMembership` + category RBAC |

## 2. Tenancy, RBAC, Employees & Platform

| Module | Endpoints | Permission |
|---|---|---|
| Tenants & Settings | `GET/POST /tenants/`, `GET/PATCH /tenants/{id}/`, `GET/PATCH /tenants/{id}/settings/`, `.../notifications/` | `business.view` / `settings.view` / `settings.update` |
| Branches | `GET/POST /tenants/{id}/branches/`, `PATCH/DELETE /tenants/{id}/branches/{branchId}/` | `branches.*` |
| Employees & Invites | `GET /tenants/{id}/employees/`, `PATCH /tenants/{id}/employees/{empId}/`, `GET/POST /tenants/{id}/invitations/`, `POST .../resend/`, `.../revoke/` | `employees.*` |
| Roles & Permissions | `GET /tenants/{id}/permissions/`, `GET/POST /tenants/{id}/roles/`, `GET/PATCH/DELETE /tenants/{id}/roles/{roleId}/`, `POST .../duplicate/` | `roles.*` |
| Notifications | `GET /tenants/{id}/notifications/`, `POST .../read-all/`, `.../read/` | `HasActiveTenantMembership` |
| Platform Super Admin | `GET /platform/metrics/`, `GET /platform/usage/`, `GET /platform/businesses/`, `.../status/`, `/platform/users/`, `/platform/plans/`, `/platform/subscriptions/tenants/`, `/platform/integrations/`, `/platform/audit-logs/`, `/platform/settings/` | `IsPlatformSuperAdmin` |

## 3. Operations, Purchasing, Sales & Returns (Phases 2–3)

- **Warehouses**: `/tenants/{id}/warehouses/`, `/tenants/{id}/storage-locations/` (`warehouses.*`)
- **Suppliers & Customers**: `/tenants/{id}/suppliers/`, `/tenants/{id}/customer-groups/`, `/tenants/{id}/customers/` (`suppliers.*`, `customers.*`)
- **Products Catalog**: `/tenants/{id}/product-categories/`, `/tenants/{id}/product-brands/`, `/tenants/{id}/units/`, `/tenants/{id}/products/`, `/tenants/{id}/products/{pid}/adjust-stock/` (`products.*`)
- **Inventory**: `/tenants/{id}/inventory/overview/`, `/movements/`, `/adjustments/`, `/transfers/`, `/transfers/{tid}/{action}/`, `/low-stock/`, `/low-stock/requisitions/`, `/batches/` (`inventory.*`)
- **Purchasing**: `/tenants/{id}/purchasing/dashboard/`, `/requisitions/`, `/quotations/`, `/orders/`, `/grns/`, `/bills/`, `/bills/{bid}/cancel/`, `/bills/{bid}/payments/` (`purchases.*`)
- **Sales, Fulfilment & Billing**: `/tenants/{id}/sales/dashboard/`, `/quotations/`, `/orders/`, `/fulfilment/dashboard/`, `/fulfilment/picking/`, `/fulfilment/packing/`, `/fulfilment/dispatches/`, `/billing/invoices/`, `/billing/invoices/{iid}/payments/`, `/billing/payments/` (`sales.*`, `fulfilment.*`, `sales.record_payments`)
- **Returns**: `/tenants/{id}/returns/sales/`, `/returns/purchases/`, `/returns/replacements/`, `/billing/credit-notes/`, `/billing/debit-notes/` (`returns.*`, `sales.view`, `purchases.view`, `finance.view_subledgers`)

## 4. Finance, Logistics, Communications, Automation & Analytics (Phases 4–6)

- **Finance (`/tenants/{id}/finance/...`)**: `dashboard/`, `accounts/`, `periods/`, `periods/{pid}/{open|soft-close|close|reopen}/`, `journals/`, `journals/{jid}/{post|reverse|discard}/`, `reports/general-ledger/`, `reports/trial-balance/`, `reports/statements/`, `reports/cash-flow/`, `subledgers/`, `bank-accounts/`, `reconciliation/lines/`, `reconciliation/lines/{lid}/{match|unmatch|exclude}/`, `expenses/`, `tax/gst-summary/`.
- **Logistics (`/tenants/{id}/logistics/...`)**: `deliveries/`, `deliveries/{did}/assign/`, `deliveries/{did}/status/`, `deliveries/{did}/complete/`, `routes/`, `routes/{rid}/{start|complete|cancel}/`, `drivers/`, `tracking/{ref}/`.
- **Communications (`/tenants/{id}/communications/...`)**: `history/`, `send/`, `providers/`, `providers/{channel}/`, `consents/`, `follow-ups/`, `follow-ups/{tid}/{complete|dismiss}/`.
- **Automation (`/tenants/{id}/automation/...`)**: `rules/`, `rules/{rid}/`, `rules/{rid}/toggle/`, `executions/`, `executions/{eid}/{retry|cancel}/`, `events/`, `schedules/run/`.
- **Analytics (`/tenants/{id}/analytics/...`)**: `executive/`, `operations/`, `forecasting/`, `reports/catalog/`, `reports/run/`, `reports/export/`, `exports/`, `scheduled-reports/`, `scheduled-reports/{sid}/{toggle|run-now}/`, `insights/`.
