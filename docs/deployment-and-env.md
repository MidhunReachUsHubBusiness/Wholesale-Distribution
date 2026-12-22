# Environment & Deployment Setup Guide

## 1. Environment Files

Never commit `.env` files containing credentials. Both `server/.env` and `frontend/.env` are excluded from version control.

### Backend (`server/.env`)

- **Django Core**: `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_TIME_ZONE`
- **Supabase PostgreSQL**: `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE=require` (or `DATABASE_URL`) — uses `django.db.backends.postgresql` (Supavisor Session Pooler port `5432` supported).
- **Supabase Storage**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET_PRIVATE=business-private`, `SUPABASE_STORAGE_BUCKET_PUBLIC=business-public`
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
