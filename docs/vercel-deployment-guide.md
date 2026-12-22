# Vantix Wholesale OS — Vercel Production Deployment Guide

This guide covers deploying **Vantix Wholesale OS** from its single monorepo onto **one Vercel project and one public domain** using **Vercel Services**, backed by **Supabase PostgreSQL**, **Supabase Storage**, **Gmail SMTP**, and a **separate persistent worker host** for **Redis + Celery Worker + Celery Beat**.

---

## 1. Actual Repository Structure

```text
Wholesale-Distribution/
├── vercel.json                     # Root Vercel Services & rewrite routing config
├── .vercelignore                   # Excludes local .env*, venv, node_modules, build outputs
├── .gitignore                      # Ignores secrets (.env) while keeping .env.example & .env.production
├── docs/
│   └── vercel-deployment-guide.md  # This production deployment guide
├── frontend/                       # React 19 + TypeScript + Vite SPA service
│   ├── .env.example                # Public frontend env documentation
│   ├── .env.production             # Non-secret production defaults (VITE_API_MODE=api, /api/v1)
│   ├── package.json
│   ├── vite.config.ts
│   ├── src/
│   │   ├── app/router/AppRouter.tsx    # Tenant routes (/app/*) + Super Admin routes (/platform/*)
│   │   ├── config/env.ts               # Runtime API base URL resolver (/api/v1 in PROD)
│   │   └── services/api/httpClient.ts  # Axios client (withCredentials + X-CSRFToken + X-Tenant-ID)
│   └── tests/
└── server/                         # Django 6.1 + DRF backend service
    ├── .env.example                # Backend env template (no secrets)
    ├── .python-version             # Pins Python 3.12 on Vercel
    ├── manage.py
    ├── requirements.txt            # Includes whitenoise==6.12.0, psycopg2-binary, supabase, celery
    ├── config/
    │   ├── celery.py               # Celery app (`wholesale_distribution`), defaults to config.settings
    │   ├── wsgi.py                 # WSGI entrypoint (`config.wsgi:application`)
    │   ├── urls.py                 # Mounts /admin/ and /api/v1/*
    │   └── settings/
    │       ├── __init__.py         # Selects .production when DJANGO_ENV=production
    │       ├── base.py             # Shared middleware (WhiteNoise + CORS), DRF, JWT, logging, storage
    │       ├── development.py
    │       └── production.py       # HTTPS proxy headers, strict cookies, WhiteNoise manifest, CORS/CSRF
    ├── apps/
    ├── shared/
    │   ├── utilities/db.py         # Supabase PostgreSQL + Supavisor Transaction Pooler (port 6543)
    │   └── storage/                # Supabase Storage (`business-private`, `business-public`)
    └── tests/
```

---

## 2. Vercel Single-Project Services Configuration

Root [vercel.json](../vercel.json) defines two isolated services under a single Vercel project using the current supported `services` + `rewrites` schema:

- **`frontend` (`root: "frontend"`, `framework: "vite"`)**
  - Installs via `npm ci`, builds via `npm run build` (`tsc -b && vite build`), and outputs static assets from `frontend/dist`.
  - Declares a service-level rewrite `{ "source": "/(.*)", "destination": "/index.html" }` so React Router deep links (`/login`, `/businesses`, `/app/*`, `/platform/*`) work on direct page loads and refreshes.
- **`backend` (`root: "server"`, `framework: "django"`, `entrypoint: "config.wsgi:application"`)**
  - Runs on Vercel's Python 3.12 serverless runtime (pinned via [server/.python-version](../server/.python-version)).
  - Vercel's Django framework integration runs `collectstatic` using `STATIC_ROOT = BASE_DIR / 'staticfiles'`, serving `/static/*` from the CDN with `WhiteNoiseMiddleware` (`CompressedManifestStaticFilesStorage`) in Django's WSGI stack as backup.

### Domain and Path Routing Table

All paths share one public origin (e.g. `https://vantix.vercel.app`) to keep same-origin `HttpOnly` JWT cookies and Django CSRF tokens working without cross-site cookie issues:

| Incoming Path | Matched Rewrite Rule | Target Service | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/*` | `{ "source": "/api/(.*)" }` | `backend` | Django REST Framework API (`/api/v1/auth/*`, `/api/v1/tenants/*`, `/api/v1/platform/*`, `/api/v1/health/`) |
| `/admin` | `{ "source": "/admin" }` | `backend` | Django Admin entrypoint (redirects to `/admin/`) |
| `/admin/*` | `{ "source": "/admin/(.*)" }` | `backend` | Actual Django Admin portal (`/admin/`, `/admin/login/`, model management) |
| `/static/*` | `{ "source": "/static/(.*)" }` | `backend` | Collected Django Admin & DRF static CSS/JS via WhiteNoise / Vercel CDN |
| `/*` (all others) | `{ "source": "/(.*)" }` | `frontend` | React + Vite SPA (`/`, `/login`, `/app/*`, `/platform/*`, `/assets/*`) |

> **Admin Route Separation:** Frontend SaaS Super Admin routes live under `/platform/*` (`/platform/dashboard`, `/platform/businesses`, `/platform/users`, `/platform/subscriptions`, `/platform/plans`, `/platform/usage`, `/platform/integrations`, `/platform/audit-logs`, `/platform/settings`), while backend Super Admin REST API endpoints remain at `/api/v1/platform/*`. `/admin/*` belongs exclusively to Django Admin.

---

## 3. Required Environment Variables

Configure all secrets directly in **Vercel Project Settings -> Environment Variables** (Production and Preview scopes). Never commit `.env` files. Reference templates: [server/.env.example](../server/.env.example) and [frontend/.env.example](../frontend/.env.example).

### Backend Service Variables (Vercel Environment Variables)

| Variable | Example / Value | Notes |
| :--- | :--- | :--- |
| `DJANGO_ENV` | `production` | Activates `config.settings.production` |
| `DJANGO_SECRET_KEY` | Strong random 50+ char string | Required; never reuse local/dev keys |
| `DJANGO_ALLOWED_HOSTS` | `vantix.vercel.app` | Comma-separated production domain(s); Vercel preview/branch hosts are also trusted when `VERCEL=1` |
| `FRONTEND_BASE_URL` | `https://vantix.vercel.app` | Used in verification/reset/invitation email links and auto-derived into CORS/CSRF origins |
| `CORS_ALLOWED_ORIGINS` | `https://vantix.vercel.app` | Explicitly set custom domains; localhost is never included by default in production |
| `CSRF_TRUSTED_ORIGINS` | `https://vantix.vercel.app` | Required for `/admin/login/` and unsafe cookie-authenticated `/api/v1/*` requests |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require` | **Use Supavisor Transaction Pooler (`6543`) for Vercel serverless.** Automatically sets `CONN_MAX_AGE=0` and `DISABLE_SERVER_SIDE_CURSORS=True`. Do **not** define discrete `DB_*` variables alongside `DATABASE_URL`. |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `<service-role-key>` | Server-only secret for Supabase Storage signed upload/download operations |
| `SUPABASE_STORAGE_BUCKET_PRIVATE` | `business-private` | Private documents, invoices, bank statements |
| `SUPABASE_STORAGE_BUCKET_PUBLIC` | `business-public` | Public product/brand media |
| `SUPABASE_SIGNED_URL_EXPIRES_SECONDS` | `300` | Signed URL TTL |
| `DJANGO_EMAIL_BACKEND` | `django.core.mail.backends.smtp.EmailBackend` | Console/dummy/locmem backends are rejected in production |
| `EMAIL_HOST` | `smtp.gmail.com` | SMTP server |
| `EMAIL_PORT` | `587` | STARTTLS port |
| `EMAIL_USE_TLS` | `True` | Must be `True` (and `EMAIL_USE_SSL=False`) for port `587` |
| `EMAIL_USE_SSL` | `False` | Leave `False` when using TLS on port `587` |
| `EMAIL_HOST_USER` | `<your-gmail@gmail.com>` | SMTP username |
| `EMAIL_HOST_PASSWORD` | `<16-char Google App Password>` | Backend-only secret |
| `DEFAULT_FROM_NAME` | `Vantix OS` | Sender display name |
| `DEFAULT_FROM_EMAIL` | `<your-gmail@gmail.com>` | Must be authorized by SMTP provider |
| `EMAIL_TIMEOUT` | `15` | Socket timeout in seconds |

### Frontend Build Variables

Non-secret production defaults live in [frontend/.env.production](../frontend/.env.production) (`VITE_API_MODE=api`, `VITE_API_BASE_URL=/api/v1`, `VITE_AUTH_TOKEN_STRATEGY=cookie`), and [frontend/src/config/env.ts](../frontend/src/config/env.ts) defaults production builds to `/api/v1` and `'api'`. You may optionally set `VITE_API_MODE=api`, `VITE_API_BASE_URL=/api/v1`, and `VITE_AUTH_TOKEN_STRATEGY=cookie` in Vercel Environment Variables to override build defaults explicitly.

---

## 4. Deployment Instructions

1. **Ensure PostgreSQL migrations and buckets exist (do not reset existing Supabase data):**
   Verify Supabase buckets `business-private` and `business-public` exist, and apply pending migrations using the session pooler or direct connection (Section 6).
2. **Import repository in Vercel:**
   Create a single Vercel project from the GitHub repository with the **Root Directory left as repository root (`.`)** so Vercel detects root [vercel.json](../vercel.json).
3. **Add Environment Variables in Vercel Dashboard:**
   Populate all required Backend variables above under **Production** (and **Preview** if using preview deployments). Do not set conflicting `DB_*` variables when `DATABASE_URL` is configured.
4. **Verify Build Settings:**
   Because root [vercel.json](../vercel.json) defines `services`, keep Vercel Project Dashboard overrides blank so each service uses its own configured `framework`, `root`, `buildCommand`, and `entrypoint`.
5. **Deploy and Verify Smoke Endpoints:**
   - Frontend: `GET https://<domain>/` and deep link `GET https://<domain>/platform/dashboard`
   - Health: `GET https://<domain>/api/v1/health/` (returns `databaseEngine: django.db.backends.postgresql` and `SupabaseDjangoStorage`)
   - Django Admin: `GET https://<domain>/admin/login/` and static CSS `GET https://<domain>/static/admin/css/base.css`

---

## 5. Django Admin Access

- Visit `https://<domain>/admin/`. Unauthenticated requests redirect (`302`) to `/admin/login/`.
- Authenticate with a staff/superuser record in `accounts.User` (`USERNAME_FIELD = 'email'`).
- Django Admin static CSS and JS are served under `/static/admin/*` through the `backend` service (`WhiteNoiseMiddleware` + `CompressedManifestStaticFilesStorage`).
- Production OpenAPI endpoints (`/api/v1/schema/`, `/api/v1/docs/`, `/api/v1/redoc/`) are restricted in `config/settings/production.py` via `SPECTACULAR_SETTINGS['SERVE_PERMISSIONS'] = ['rest_framework.permissions.IsAdminUser']`.

---

## 6. Database Migration Instructions (Supabase)

Do **not** run `migrate` inside Vercel serverless request functions, and avoid running schema DDL over Supavisor Transaction Pooler (`port 6543`). Use **Supabase Direct Connection or Session Pooler (`port 5432`)** from your CI pipeline or operator shell:

```powershell
# PowerShell example (run from server/ directory against Session Pooler port 5432)
$env:DJANGO_ENV = "production"
$env:DJANGO_SECRET_KEY = "<same-prod-secret>"
$env:DJANGO_ALLOWED_HOSTS = "vantix.vercel.app"
$env:FRONTEND_BASE_URL = "https://vantix.vercel.app"
$env:DATABASE_URL = "postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"
$env:DJANGO_EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
$env:EMAIL_HOST = "smtp.gmail.com"
$env:EMAIL_HOST_USER = "<your-gmail@gmail.com>"
$env:EMAIL_HOST_PASSWORD = "<app-password>"
$env:DEFAULT_FROM_EMAIL = "<your-gmail@gmail.com>"

.\venv\Scripts\python.exe manage.py migrate --noinput
```

Verify migration state afterward without modifying data:

```powershell
.\venv\Scripts\python.exe manage.py makemigrations --check --dry-run
```

---

## 7. Creating a Django Superuser Without Duplicates

`accounts.User` uses `email` as `USERNAME_FIELD` and requires `first_name` (`REQUIRED_FIELDS = ['first_name']`). Creating a superuser via `User.objects.create_superuser(...)` automatically sets `is_staff=True`, `is_superuser=True`, `is_platform_admin=True`, `is_active=True`, and `email_verified=True`.

### Option A — Interactive Check & Create (Recommended)

```powershell
# Run from server/ with production DJANGO_ENV and DATABASE_URL (port 5432)
.\venv\Scripts\python.exe manage.py shell -c "from apps.accounts.models import User; print(User.objects.filter(is_superuser=True).values_list('email', 'is_active', 'is_staff'))"
```

If your admin email is not listed, create it interactively:

```powershell
.\venv\Scripts\python.exe manage.py createsuperuser --email admin@yourdomain.com --first_name Platform
```

### Option B — Idempotent Scripted Creation (Zero Duplicate Risk)

Read credentials from environment variables (`SUPERUSER_EMAIL`, `SUPERUSER_PASSWORD`, `SUPERUSER_FIRST_NAME`, `SUPERUSER_LAST_NAME`) rather than hardcoding secrets:

```powershell
$env:SUPERUSER_EMAIL = "admin@yourdomain.com"
$env:SUPERUSER_FIRST_NAME = "Platform"
$env:SUPERUSER_LAST_NAME = "Owner"
# Prompt safely without echoing password:
$sec = Read-Host "Enter Superuser Password" -AsSecureString
$env:SUPERUSER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))

.\venv\Scripts\python.exe manage.py shell -c "import os; from apps.accounts.models import User; email = os.environ['SUPERUSER_EMAIL'].strip().lower(); exists = User.objects.filter(email__iexact=email).exists(); print('ALREADY_EXISTS' if exists else User.objects.create_superuser(email=email, password=os.environ['SUPERUSER_PASSWORD'], first_name=os.environ['SUPERUSER_FIRST_NAME'], last_name=os.environ.get('SUPERUSER_LAST_NAME', '')).email)"
Remove-Item Env:SUPERUSER_PASSWORD
```

If the user already exists as a non-superuser account, inspect it in `/admin/accounts/user/` or promote explicitly rather than inserting a duplicate row.

---

## 8. Celery, Celery Beat & Redis Deployment (Separate Worker Host)

Vercel Serverless Functions only live for the duration of an HTTP request and **cannot** maintain persistent Celery workers, Redis pub/sub listeners, or `celery beat` schedulers. Keep all background scheduling intact on a dedicated worker host (for example: Render Background Worker, Railway service, Fly.io machine, or VPS).

### Existing Celery Configuration (`server/config/celery.py`)

- Celery app name: `wholesale_distribution`
- Default settings module: `config.settings` (reads `DJANGO_ENV=production`)
- Periodic Beat schedules defined in `server/config/settings/base.py`:
  - `automation-scheduled-rules-hourly` (`apps.automation.run_scheduled_automations_periodic`, every 3600s)
  - `analytics-scheduled-reports-daily` (`apps.analytics.run_scheduled_reports_periodic`, every 86400s)
- Note: User registration verification, password reset, and team invitation emails use Django's synchronous SMTP helpers so API responses immediately report real delivery outcomes without masking SMTP failures.

### Worker Host Setup

Deploy the `server/` directory on your persistent worker platform with:

1. **Managed Redis** (e.g. Upstash Redis with TLS `rediss://`, Redis Cloud, or self-hosted Redis) exposed to the worker host via:
   - `REDIS_URL=rediss://default:<password>@<host>:<port>/0`
   - `CELERY_BROKER_URL=$REDIS_URL`
   - `CELERY_RESULT_BACKEND=$REDIS_URL`
2. **Same Backend Environment Variables as Vercel** (`DJANGO_ENV=production`, `DJANGO_SECRET_KEY`, `DATABASE_URL` or session-pooler Postgres URI, `SUPABASE_*`, `EMAIL_*`, `FRONTEND_BASE_URL`).
3. **Two Persistent Processes:**
   - **Celery Worker:**
     ```bash
     celery -A config worker --loglevel=info --concurrency=2
     ```
   - **Celery Beat Scheduler (single instance only to avoid duplicate periodic triggers):**
     ```bash
     celery -A config beat --loglevel=info --schedule=/tmp/celerybeat-schedule
     ```

---

## 9. Troubleshooting

- **Conflicting database configuration error (`ImproperlyConfigured`)**
  - Cause: Setting both `DATABASE_URL` and any discrete `DB_NAME` / `DB_USER` / `DB_HOST` variable simultaneously.
  - Fix: Remove discrete `DB_*` keys when using `DATABASE_URL` in Vercel Environment Variables.
- **CSRF `403` on `/admin/login/` or `POST /api/v1/auth/*`**
  - Check that `CSRF_TRUSTED_ORIGINS` includes your exact `https://<domain>` origin and `SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')` is active (`DJANGO_ENV=production`).
- **Cookies missing or infinite HTTPS redirect loop**
  - Confirm `DJANGO_ENV=production` is set and requests arrive through Vercel's HTTPS edge (`X-Forwarded-Proto: https`). Because frontend and backend run on the same origin, `SameSite='Lax'` and `Secure=True` cookies are sent on `/api/v1/*`.
- **Django Admin loads without CSS/JS (`/static/*` returns 404)**
  - Ensure `/static/(.*)` in root [vercel.json](../vercel.json) routes to `{ "service": "backend" }`, `STATIC_URL = '/static/'`, and `whitenoise` is present in [server/requirements.txt](../server/requirements.txt).
- **Database connection exhaustion or cursor errors on serverless cold bursts**
  - Ensure Vercel uses Supabase's **Transaction Pooler port `6543`** in `DATABASE_URL` so `shared/utilities/db.py` sets `CONN_MAX_AGE=0` and `DISABLE_SERVER_SIDE_CURSORS=True`.
- **Emails fail with SMTP authentication error**
  - Verify `EMAIL_HOST=smtp.gmail.com`, `EMAIL_PORT=587`, `EMAIL_USE_TLS=True`, `EMAIL_USE_SSL=False`, and `EMAIL_HOST_PASSWORD` is a valid 16-character Google App Password without spaces/quotes issues.

---

## 10. Pre-Launch Security Checklist

- [ ] `DEBUG=False` verified (`DJANGO_ENV=production`)
- [ ] Unique, high-entropy `DJANGO_SECRET_KEY` set only in Vercel & worker secrets
- [ ] `DJANGO_ALLOWED_HOSTS` restricts hosts to production domain(s) (never `*`)
- [ ] `CORS_ALLOWED_ORIGINS` & `CSRF_TRUSTED_ORIGINS` contain only trusted HTTPS domains (no `localhost` origins)
- [ ] `SECURE_SSL_REDIRECT=True`, `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`, and HSTS enabled
- [ ] `vantix_access` and `vantix_refresh` cookies remain `HttpOnly=True`, `Secure=True`, `SameSite='Lax'`
- [ ] `SUPABASE_SERVICE_ROLE_KEY` and `EMAIL_HOST_PASSWORD` exist only on server/worker environments, never exposed to `frontend/` (`VITE_*`)
- [ ] No `.env` files committed to Git or bundled into `.vercelignore` uploads
- [ ] Private tenant documents remain in `business-private` using short-lived signed URLs (`SUPABASE_SIGNED_URL_EXPIRES_SECONDS=300`)
- [ ] Frontend React Super Admin routes live at `/platform/*`; `/admin/*` serves only Django Admin
- [ ] API schema/docs endpoints require `IsAdminUser` in production
