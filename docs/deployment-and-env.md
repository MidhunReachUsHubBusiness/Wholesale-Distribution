# Environment & Deployment Setup Guide

## 1. Environment Files

Never commit `.env` files containing credentials. Both `server/.env` and `frontend/.env` are excluded from version control.

### Backend (`server/.env`)

- **Django Core**: `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_TIME_ZONE`
- **Supabase PostgreSQL**: `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE=require` (or `DATABASE_URL`) — uses `django.db.backends.postgresql` (Supavisor Session Pooler port `5432` supported).
- **Supabase Storage**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET_PRIVATE=business-private`, `SUPABASE_STORAGE_BUCKET_PUBLIC=business-public`
- **Transactional Email / SMTP** *(backend only — never expose to React frontend)*:
  - `DJANGO_EMAIL_BACKEND` (or `EMAIL_BACKEND`): `django.core.mail.backends.smtp.EmailBackend` (mandatory transactional backend in production; console/dummy/locmem backends are rejected when `DJANGO_ENV=production`)
  - `EMAIL_HOST`: SMTP provider hostname (e.g., `smtp.gmail.com`, `smtp.resend.com`, `smtp.sendgrid.net`, `smtp-relay.brevo.com`, `email-smtp.<region>.amazonaws.com`)
  - `EMAIL_PORT`: `587` (STARTTLS) or `465` (SSL)
  - `EMAIL_HOST_USER`: SMTP username / Gmail address / API key user
  - `EMAIL_HOST_PASSWORD`: SMTP password / Google App Password / API key secret
  - `EMAIL_USE_TLS`: `True` for port `587` STARTTLS (`EMAIL_USE_SSL=False`; mutually exclusive)
  - `EMAIL_USE_SSL`: `False` (`True` only for implicit SSL port `465` with `EMAIL_USE_TLS=False`)
  - `EMAIL_TIMEOUT`: socket timeout in seconds (`10` dev / `15` prod default)
  - `DEFAULT_FROM_NAME`: sender display name (e.g., `Vantix Wholesale OS`)
  - `DEFAULT_FROM_EMAIL`: verified sender address matching the SMTP provider (e.g., `Vantix Wholesale OS <your-account@gmail.com>`)
  - `EMAIL_VERIFICATION_CODE_TTL_MINUTES`: verification OTP lifetime in minutes (default `15`)
  - `EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS`: per-email minimum resend cooldown in seconds (default `60`)
  - `EMAIL_VERIFICATION_MAX_RESENDS_PER_HOUR`: maximum verification resends per email per hour (default `5`)
  - `EMAIL_VERIFICATION_MAX_ATTEMPTS`: max OTP attempts before requiring a new code (default `5`)
  - `AUTH_RESEND_VERIFICATION_THROTTLE_RATE`: DRF endpoint IP rate limit (default `20/hour`)
  - `FRONTEND_BASE_URL`: base URL of the React frontend used to build invitation join links (e.g., `http://localhost:5174` in dev, mandatory in production; never hard-coded)
  - `INVITATION_EXPIRY_DAYS`: team invitation validity period in days (default `7`)
  - `INVITATION_RESEND_COOLDOWN_SECONDS`: minimum seconds between resends per invitation (default `30`)
  - `TENANT_INVITATION_RESEND_THROTTLE_RATE`: DRF rate limit for invitation resend endpoint (default `30/hour`)
- **JWT & Cookies**: `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `JWT_ACCESS_TOKEN_LIFETIME_MINUTES`, `JWT_REFRESH_TOKEN_LIFETIME_DAYS`, `AUTH_USE_HTTPONLY_COOKIE`
- **Celery / Redis**: `REDIS_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`

### Frontend (`frontend/.env`)

- `VITE_API_MODE=api` (`mock` uses lazy in-browser mock adapter; `api` targets Django REST Framework)
- `VITE_API_BASE_URL=http://localhost:8000/api/v1`
- `VITE_AUTH_TOKEN_STRATEGY=cookie`

## 2. Local Verification Commands

```powershell
# Backend virtual environment & system checks
cd server
.\venv\Scripts\python.exe manage.py check
.\venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\venv\Scripts\python.exe manage.py spectacular --validate --fail-on-warn --file _openapi.yaml
.\venv\Scripts\python.exe manage.py ensure_storage_buckets
.\venv\Scripts\python.exe manage.py migrate --noinput
.\venv\Scripts\python.exe manage.py test tests --keepdb -v 1

# Run Django dev server & Celery worker (optional for scheduled periodic runs)
.\venv\Scripts\python.exe manage.py runserver 0.0.0.0:8000
.\venv\Scripts\celery.exe -A config worker -l info
.\venv\Scripts\celery.exe -A config beat -l info

# Frontend build & typecheck
cd ..\frontend
npm run typecheck
npm run build
npm run dev
```

Note: Do not run PostgreSQL `FLUSH`/drop commands or use SQLite fallback on Supabase databases. Always run Django tests against remote Supabase using `--keepdb` so Session Pooler teardown does not hit active pooler connection locks.
