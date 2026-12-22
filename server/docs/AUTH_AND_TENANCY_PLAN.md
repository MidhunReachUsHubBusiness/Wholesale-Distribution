# Authentication, Custom User & Multi-Tenant Architecture Plan (Pre-Migration Blueprint)

> **Migration Lock Notice:** No Django database migrations (`makemigrations` or `migrate`) have been created or executed in Task 01. Initial migrations MUST NOT run until `apps.accounts.User` is implemented and registered in `AUTH_USER_MODEL = 'accounts.User'` inside `config/settings/base.py`. Running `migrate` earlier would bind `django.contrib.admin` and `rest_framework_simplejwt.token_blacklist` permanently to Django's built-in `auth.User`.

---

## 1. Administrative Separation

1. **SaaS Platform Super Admin (`User.is_platform_admin = True`):**
   - Platform-level operators governing `/api/v1/platform/*` (tenant approvals/suspensions, plan catalogs, entitlements, PII-free aggregate usage telemetry, integration boundaries, immutable audit logs).
   - Strictly isolated from business tenant operational records (cannot mutate tenant GL journals or inspect tenant customer PII unless an explicit audited impersonation policy is ever introduced later).
2. **Business / Tenant Administration (`BusinessMembership`):**
   - Standard platform users can belong to **zero, one, or multiple** `Business` workspaces without re-authenticating or creating duplicate credentials.
   - Each `(user, business)` link carries an explicit status (`active`, `invited`, `suspended`, `deactivated`), `is_owner`, and tenant-scoped `TenantRole`.

---

## 2. Planned Core Models (`apps.accounts` & `apps.tenancy`)

### `apps.accounts`
- **`User(AbstractBaseUser, PermissionsMixin, TimeStampedModel)`** (`AUTH_USER_MODEL = 'accounts.User'`):
  - `id`: `UUIDField` primary key
  - `email`: `EmailField(unique=True)` — `USERNAME_FIELD = 'email'`
  - `full_name`: `CharField`
  - `phone`: `CharField`
  - `email_verified`: `BooleanField(default=False)`
  - `is_platform_admin`: `BooleanField(default=False)` (SaaS owner flag, distinct from tenant ownership)
  - `is_staff`, `is_active`, `status` (`active | pending_verification | suspended`), `last_login_at`, `avatar`
- **`EmailVerificationToken` & `PasswordResetToken`**: Hashed one-time tokens with explicit expiry and used timestamps.

### `apps.tenancy`
- **`Business` (Tenant Root)**: Legal & trade name, business type/category, GSTIN/PAN/tax registration regime (`regular_gst | composition | unregistered | vat_international`), currency (`INR`), timezone (`Asia/Kolkata`), fiscal year start month, plan assignment, status (`active | pending_setup | suspended`).
- **`Branch`**: Business distribution hubs with primary flag and address fields.
- **`TenantRole` & `PermissionDefinition` / `TenantRolePermission`**:
  - Supports the 7 system-protected wholesale roles (`Business Owner`, `Business Manager`, `Sales Executive`, `Purchase Manager`, `Warehouse Manager`, `Accountant`, `Delivery Staff`) plus custom tenant roles.
  - System owner protection preserves `OWNER_PROTECTED_PERMISSIONS` (`business.*`, `employees.*`, `roles.*`, etc.).
- **`BusinessMembership`**: Unique constraint `(user, business)`, references `TenantRole` & optional default `Branch`, records `is_owner`, `department`, `status`, `joined_at`.
- **`BusinessInvitation`**: Tokenized invitation lifecycle (`pending | accepted | expired | revoked`) bound to target `business`, email, and assigned `TenantRole`.

---

## 3. Authentication & Tenant Context Switching Flow

1. **Dual JWT Strategy (matching frontend `VITE_AUTH_TOKEN_STRATEGY`):**
   - **Cookie Mode (`cookie`, default recommended):** Login/Verify sets `HttpOnly`, `SameSite=Lax`, path-scoped JWT access + refresh cookies paired with Django CSRF cookie (`X-CSRFToken` validated on unsafe HTTP methods).
   - **Memory Mode (`memory` fallback):** Access JWT returned in payload and sent via `Authorization: Bearer <token>`, while refresh token remains cookie-backed or blacklisted on rotation via `simplejwt.token_blacklist`.
2. **Business Switching Without Re-Login:**
   - User authenticates once (`POST /api/v1/auth/login/`), returning user profile + `GET /api/v1/tenants/` memberships.
   - Frontend passes active business scope via path `/api/v1/tenants/{tenant_id}/...` AND `X-Tenant-ID` header.
   - Backend `TenantAccessPermission` verifies `BusinessMembership(user=request.user, business_id=tenant_id, status='active')` AND checks required RBAC permission codes on every request.
   - Changing the active business in UI simply switches `{tenant_id}` / `X-Tenant-ID`; every query executes server-side queryset filtering `.filter(tenant_id=request.tenant.id)`.

---

## 4. Planned Next Sequence (After Task 01 Approval)

1. Add `apps.accounts` (`AUTH_USER_MODEL = 'accounts.User'`), `apps.tenancy`, and `apps.super_admin` to `LOCAL_APPS`.
2. Configure PostgreSQL credentials in `server/.env` and verify PostgreSQL connectivity.
3. Generate & inspect clean initial migrations bound to `accounts.User`.
4. Implement Auth, Registration/Verification, Password Reset, Multi-Tenant Onboarding, Business Switching, Employee Invitations, and RBAC Permission Matrix endpoints matching Sections 1–5 of `frontend/docs/API_INTEGRATION.md`.
