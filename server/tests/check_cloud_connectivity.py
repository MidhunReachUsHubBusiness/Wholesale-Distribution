r"""
Explicit live cloud connectivity check for Supabase PostgreSQL and Supabase Storage.

Never claims connectivity passed when credentials are missing; prints exact
unconfigured/passed/failed statuses cleanly.

Usage (from server/):
    .\venv\Scripts\python.exe tests\check_cloud_connectivity.py
"""

import os
from pathlib import Path
import sys

SERVER_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVER_DIR))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

import django

django.setup()

from django.conf import settings  # noqa: E402
from django.db import connections  # noqa: E402
from supabase import create_client  # noqa: E402


def check_postgres() -> str:
    db = settings.DATABASES['default']
    if not db.get('HOST') or not db.get('USER') or not db.get('NAME'):
        return 'NOT_CONFIGURED: Set DATABASE_URL or DB_HOST/DB_USER/DB_NAME/DB_PASSWORD in server/.env.'

    try:
        conn = connections['default']
        conn.ensure_connection()
        with conn.cursor() as cur:
            cur.execute('SELECT version();')
            version = cur.fetchone()[0]
        return f'CONNECTED: {version}'
    except Exception as exc:  # pragma: no cover
        return f'CONNECTION_FAILED: {exc}'


def check_supabase_storage() -> str:
    url = str(getattr(settings, 'SUPABASE_URL', '') or '').strip()
    key = str(getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or '').strip()
    if not url or not key:
        return 'NOT_CONFIGURED: Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server/.env.'

    try:
        client = create_client(url, key)
        buckets = client.storage.list_buckets()
        bucket_names = [getattr(b, 'name', str(b)) for b in buckets]
        return f'CONNECTED: Buckets accessible -> {bucket_names}'
    except Exception as exc:  # pragma: no cover
        return f'CONNECTION_FAILED: {exc}'


if __name__ == '__main__':
    print('PostgreSQL Status:', check_postgres())
    print('Supabase Storage Status:', check_supabase_storage())
