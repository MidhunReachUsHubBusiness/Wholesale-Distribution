# Authentication, Multi-Tenancy, Supabase Storage & RLS Architecture Plan

> **Migration Lock Notice:** No Django migrations (`makemigrations` / `migrate`) have been created or applied in Task 01. Initial migrations MUST NOT run until `apps.accounts.User` is implemented and set as `AUTH_USER_MODEL = 'accounts.User'` in `config/settings/base.py`.

---

## 1. Administrative Isolation

1. **SaaS Platform Super Admin (`User.is_platform_admin = True`):**
   - Operates strictly within `/api/v1/platform/*` governance routes (tenant onboarding/suspensions, subscription tiers, feature flags, aggregate PII-free usage counts, integration boundaries, immutable audit logs).
   - Never granted implicit access to tenant-owned business documents or Supabase private object paths unless an explicit audited policy exists.
2. **Multi-Tenant Business Administration (`BusinessMembership`):**
   - Single user identity can belong to multiple wholesale `Business` tenants simultaneously.
   - Switching businesses updates `{tenant_id}` / `X-Tenant-ID` without re-login; Django re-evaluates `BusinessMembership` status and RBAC role permissions per request.

---

## 2. Planned Core Domain & Auth Models

- **`apps.accounts.User(AbstractBaseUser, PermissionsMixin, TimeStampedModel)`**:
  - `AUTH_USER_MODEL = 'accounts.User'`, UUID primary key, unique `email`, `full_name`, `phone`, `email_verified`, `is_platform_admin`, `is_staff`, `is_active`, `status`, `avatar` metadata link (`StoredFile`).
- **`apps.tenancy`**:
  - `Business` (tenant root: name, tax registration regime `regular_gst | composition | unregistered | vat_international`, currency, timezone, financial year start, subscription tier, status).
  - `Branch`, `TenantRole` (7 system-protected defaults + custom roles), `PermissionDefinition`, `TenantRolePermission`, `BusinessMembership`, `BusinessInvitation`.
- **`apps.core.StoredFile(AbstractStoredFileMetadata)`** (from [`shared/storage/metadata.py`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/server/shared/storage/metadata.py)):
  - Stores PostgreSQL metadata (`tenant`, `uploaded_by`, `original_filename`, `stored_filename`, `storage_bucket`, `storage_path`, `content_type`, `file_size`, `checksum_sha256`, `category`, `visibility`, `upload_status`, `associated_model`, `associated_object_id`) with zero `BinaryField`.

---

## 3. Supabase Storage Tenant Security Architecture

- **Private-by-Default Buckets:** All ERP/financial documents (`customers`, `suppliers`, `purchases`, `sales`, `invoices`, `returns`, `expenses`, `deliveries`, `bank_statements`, `reports`, `business_docs`, `employees`, `products`) live inside `SUPABASE_STORAGE_BUCKET_PRIVATE` (`business-private`). Only intentionally public brand/storefront logos (`brands`) may use `business-public`.
- **Controlled Paths Only:** [`SupabaseStorageService`](file:///e:/FILES/Documents/Reach%20Us/Wholesale-Distribution/server/shared/storage/service.py) generates canonical paths (`tenants/{tenant_id}/{category}/{yyyy}/{mm}/{uuid}_{safe_name}`), rejects traversal (`..`), and enforces `assert_path_belongs_to_tenant` before any signed URL creation, download, or delete.
- **Direct Upload & Verification:** Direct uploads issue a short-lived signed upload token (`upload_status='pending_upload'`), then require backend verification (`verify_direct_upload`) to confirm existence and file size constraints before marking `'verified'`.
- **Prohibition of Local Storage:** Django `STORAGES['default']` uses `SupabaseDjangoStorage` (raising `NotImplementedError` on `.path()`), eliminating local `MEDIA_ROOT` / `FileSystemStorage`.

---

## 4. PostgreSQL Row-Level Security (RLS) Defense-in-Depth

- **Primary Application Enforcement:** Every DRF view/service filters querysets by `tenant_id=request.tenant.id` after `HasTenantMembership` & RBAC permission checks.
- **Database Defense-in-Depth:** Because Supabase exposes PostgreSQL (`postgrest`/SQL roles) and Django often connects with a privileged pooler/migration role, SQL migrations in subsequent tasks should attach PostgreSQL RLS policies (`tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`) using transaction-scoped `SET LOCAL app.current_tenant_id` for non-superuser runtime DB roles — treating RLS strictly as secondary defense alongside Django authorization, never a substitute.
