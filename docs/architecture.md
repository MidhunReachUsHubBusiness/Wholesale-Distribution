# Vantix Wholesale OS — System Architecture

## 1. Platform Overview

Vantix Wholesale OS is a multi-tenant B2B Wholesale & Distribution Business Automation SaaS platform separated into a React/TypeScript SPA (`frontend/`) and an authoritative Django REST Framework API backend (`server/`) backed by Supabase PostgreSQL and Supabase Storage.

```text
React 19 + TypeScript + Vite SPA (frontend/)
        │
        │ REST JSON (camelCase, HttpOnly JWT / Memory Bearer, X-CSRFToken, X-Tenant-ID)
        ▼
Django 6.1 + DRF 3.18 Backend (server/)
  ├── Core, Accounts, Tenancy, RBAC, Audit, Notifications, Subscriptions
  ├── Operations: Warehouses, Suppliers, Catalog, Customers, Inventory
  ├── Orders & Fulfilment: Purchasing, Sales, Fulfilment, Billing, Returns
  ├── Double-Entry Finance & Accounting: COA, Periods, Journals, GL Reports, Banking
  ├── Execution & Automation: Logistics, Communications (Mock Boundary), Automation, Analytics
        │
        ├──► Celery 5.7 + Redis (Periodic Scheduled Automation & Report Exports)
        ├──► Supabase PostgreSQL (`django.db.backends.postgresql`, `sslmode=require`)
        └──► Supabase Storage (`business-private` signed URLs, `business-public` CDN assets)
```

## 2. Two-Tier Access & Multi-Tenancy Model

Platform administration and tenant business administration are strictly isolated:

1. **SaaS Platform Administration (`IsPlatformSuperAdmin`)**
   - Manages businesses, platform users, subscription plans, tenant billing statuses, platform feature settings, integrations, and zero-PII tenant usage telemetry (`/api/v1/platform/*`).
   - Platform analytics endpoints (`/api/v1/platform/usage/`, `/api/v1/platform/metrics/`) aggregate operational counts without exposing customer names, invoice totals, or tenant GL figures.
2. **Tenant Business Workspaces (`HasActiveTenantMembership`, `HasTenantPermission`)**
   - Every business record (`Product`, `Warehouse`, `Customer`, `Supplier`, `PurchaseOrder`, `SalesOrder`, `JournalEntry`, `DeliveryTask`, etc.) carries a non-null `tenant` foreign key scoped under `/api/v1/tenants/<uuid:tenant_id>/...`.
   - `TenantContextMiddleware` and DRF permission classes verify active `BusinessMembership`, reject `X-Tenant-ID` mismatches against URL `tenant_id`, and block suspended tenants.
   - Multi-business users switch active workspace cleanly via Redux state (`activeTenantId`) and HTTP header/path routing without re-authenticating.

## 3. Authentication & Security Boundaries

- **Django Authentication Authority**: SimpleJWT issues short-lived access tokens and rotates/blacklists refresh tokens (`rest_framework_simplejwt.token_blacklist`). Supabase Auth is NOT used.
- **Browser Cookie + CSRF Strategy**: Refresh tokens can be managed via HttpOnly cookies paired with `X-CSRFToken` protection; React never reads secrets or connects directly to PostgreSQL.
- **Concurrency & Idempotency**: Financial and stock mutations use `@transaction.atomic`, `select_for_update(of=('self',))`, `IdempotencyRecord` (`Idempotency-Key` header/body), and tenant-scoped `DocumentSequence` locks (`select_for_update()`).
- **Zero-Fallback Policy**: No SQLite fallback, no local disk media storage fallback, and no Nginx layer in the application repository.
