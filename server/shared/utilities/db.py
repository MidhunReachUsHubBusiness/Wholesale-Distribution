"""
Supabase PostgreSQL database configuration builder.

Enforces one non-conflicting configuration path:
- Either `DATABASE_URL` (standard postgres:// or postgresql:// URI), OR
- Explicit `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE`.

Never falls back to SQLite and configures SSL + Supabase Supavisor pooling options.
"""

from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from django.core.exceptions import ImproperlyConfigured


def build_supabase_postgres_config(env_config: Any) -> dict[str, Any]:
    database_url = str(env_config('DATABASE_URL', default='') or '').strip()
    db_name = str(env_config('DB_NAME', default='') or '').strip()
    db_user = str(env_config('DB_USER', default='') or '').strip()
    db_password = str(env_config('DB_PASSWORD', default='') or '')
    db_host = str(env_config('DB_HOST', default='') or '').strip()
    db_port = str(env_config('DB_PORT', default='') or '').strip()
    db_sslmode = str(env_config('DB_SSLMODE', default='require') or 'require').strip()
    use_pooler_env = env_config('DB_USE_TRANSACTION_POOLER', default=None)
    conn_max_age_env = env_config('DB_CONN_MAX_AGE', default=60, cast=int)

    if database_url:
        if db_name or db_user or db_host:
            raise ImproperlyConfigured(
                'Conflicting database configuration: set either DATABASE_URL or discrete DB_* '
                'variables, not both simultaneously.'
            )
        parsed = urlparse(database_url)
        if parsed.scheme not in ('postgres', 'postgresql'):
            raise ImproperlyConfigured(
                'DATABASE_URL must use a postgres:// or postgresql:// scheme. '
                'SQLite and unsupported drivers are prohibited.'
            )
        query_params = parse_qs(parsed.query)
        sslmode = query_params.get('sslmode', [db_sslmode])[0] or 'require'
        port_str = str(parsed.port or 5432)
        name = parsed.path.lstrip('/')
        user = unquote(parsed.username or '')
        password = unquote(parsed.password or '')
        host = parsed.hostname or ''
    else:
        name = db_name
        user = db_user
        password = db_password
        host = db_host
        port_str = db_port or '5432'
        sslmode = db_sslmode

    # Supabase Supavisor Transaction Pooler listens on port 6543 and does not preserve
    # session state across transactions (requires CONN_MAX_AGE=0 and disabled server cursors).
    if use_pooler_env is None:
        is_transaction_pooler = port_str == '6543'
    else:
        is_transaction_pooler = str(use_pooler_env).strip().lower() in ('1', 'true', 'yes', 'on')

    conn_max_age = 0 if is_transaction_pooler else max(0, int(conn_max_age_env))

    options: dict[str, Any] = {
        'sslmode': sslmode,
        'connect_timeout': 10,
    }

    db_dict: dict[str, Any] = {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': name,
        'USER': user,
        'PASSWORD': password,
        'HOST': host,
        'PORT': port_str,
        'CONN_MAX_AGE': conn_max_age,
        'CONN_HEALTH_CHECKS': conn_max_age > 0,
        'OPTIONS': options,
    }

    if is_transaction_pooler:
        db_dict['DISABLE_SERVER_SIDE_CURSORS'] = True

    return db_dict
