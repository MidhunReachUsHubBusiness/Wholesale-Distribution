"""
Verification tests for Single-Project Vercel Services deployment readiness:
- Production settings (proxy SSL headers, secure cookies, CORS/CSRF without localhost, WhiteNoise)
- Supabase PostgreSQL transaction pooler compatibility
- Actual Django Admin at /admin/ and WhiteNoise static asset delivery at /static/
- Production-like HTTPS cookie authentication (login, /auth/me/, refresh, logout) & CSRF
- Celery app & periodic task configuration intact
"""

import importlib
import os
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.conf import settings
from django.core.management import call_command
from django.test import Client, SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from config.celery import app as celery_app
from shared.utilities.db import build_supabase_postgres_config


class VercelProductionSettingsTests(SimpleTestCase):
    def test_production_settings_hardening_and_vercel_origins(self) -> None:
        env = {
            'DJANGO_ENV': 'production',
            'DJANGO_SECRET_KEY': 'test-prod-secret-key-at-least-32-chars-long',
            'DJANGO_ALLOWED_HOSTS': 'vantix.vercel.app',
            'FRONTEND_BASE_URL': 'https://vantix.vercel.app',
            'CORS_ALLOWED_ORIGINS': '',
            'CSRF_TRUSTED_ORIGINS': '',
            'DJANGO_EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend',
            'EMAIL_HOST': 'smtp.gmail.com',
            'EMAIL_PORT': '587',
            'EMAIL_HOST_USER': 'sender@example.com',
            'EMAIL_HOST_PASSWORD': 'app-password',
            'DEFAULT_FROM_EMAIL': 'sender@example.com',
            'EMAIL_USE_TLS': 'True',
            'EMAIL_USE_SSL': 'False',
            'VERCEL': '1',
            'VERCEL_URL': 'vantix-preview-abc.vercel.app',
            'VERCEL_PROJECT_PRODUCTION_URL': 'vantix.vercel.app',
        }
        with patch.dict(os.environ, env, clear=False):
            import config.settings.production as prod_settings

            importlib.reload(prod_settings)

        self.assertFalse(prod_settings.DEBUG)
        self.assertEqual(prod_settings.SECURE_PROXY_SSL_HEADER, ('HTTP_X_FORWARDED_PROTO', 'https'))
        self.assertTrue(prod_settings.USE_X_FORWARDED_HOST)
        self.assertEqual(prod_settings.STATIC_URL, '/static/')
        self.assertEqual(
            prod_settings.MIDDLEWARE[:3],
            [
                'django.middleware.security.SecurityMiddleware',
                'whitenoise.middleware.WhiteNoiseMiddleware',
                'corsheaders.middleware.CorsMiddleware',
            ],
        )
        self.assertTrue(prod_settings.SESSION_COOKIE_SECURE)
        self.assertTrue(prod_settings.CSRF_COOKIE_SECURE)
        self.assertTrue(prod_settings.SESSION_COOKIE_HTTPONLY)
        self.assertEqual(prod_settings.SESSION_COOKIE_SAMESITE, 'Lax')
        self.assertEqual(prod_settings.CSRF_COOKIE_SAMESITE, 'Lax')
        self.assertIn('vantix.vercel.app', prod_settings.ALLOWED_HOSTS)
        self.assertIn('vantix-preview-abc.vercel.app', prod_settings.ALLOWED_HOSTS)
        self.assertIn('https://vantix.vercel.app', prod_settings.CORS_ALLOWED_ORIGINS)
        self.assertIn('https://vantix-preview-abc.vercel.app', prod_settings.CSRF_TRUSTED_ORIGINS)
        self.assertNotIn('http://localhost:5174', prod_settings.CORS_ALLOWED_ORIGINS)
        self.assertNotIn('http://localhost:5174', prod_settings.CSRF_TRUSTED_ORIGINS)
        self.assertEqual(
            prod_settings.SPECTACULAR_SETTINGS['SERVE_PERMISSIONS'],
            ['rest_framework.permissions.IsAdminUser'],
        )

    def test_transaction_pooler_disables_persistent_conns_and_server_cursors(self) -> None:
        values = {
            'DATABASE_URL': 'postgresql://postgres.proj:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require',
        }
        db = build_supabase_postgres_config(lambda k, default=None, cast=None: cast(values.get(k, default)) if cast and values.get(k, default) is not None else values.get(k, default))
        self.assertEqual(db['CONN_MAX_AGE'], 0)
        self.assertFalse(db['CONN_HEALTH_CHECKS'])
        self.assertTrue(db['DISABLE_SERVER_SIDE_CURSORS'])

    def test_whitenoise_serves_collected_admin_static_assets(self) -> None:
        with TemporaryDirectory() as tmp_static:
            with override_settings(
                DEBUG=False,
                ALLOWED_HOSTS=['vantix.vercel.app', 'testserver'],
                SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO', 'https'),
                STATIC_ROOT=tmp_static,
                STATIC_URL='/static/',
                WHITENOISE_ROOT=None,
                WHITENOISE_USE_FINDERS=False,
                WHITENOISE_AUTOREFRESH=False,
                STORAGES={
                    **settings.STORAGES,
                    'staticfiles': {
                        'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage',
                    },
                },
            ):
                call_command('collectstatic', '--noinput', verbosity=0)

                static_client = Client()
                css_resp = static_client.get('/static/admin/css/base.css')
                self.assertEqual(css_resp.status_code, status.HTTP_200_OK)
                self.assertIn('text/css', css_resp.headers.get('Content-Type', ''))
                css_bytes = b''.join(css_resp.streaming_content) if css_resp.streaming else css_resp.content
                self.assertGreater(len(css_bytes), 100)

                js_resp = static_client.get('/static/admin/js/nav_sidebar.js')
                self.assertEqual(js_resp.status_code, status.HTTP_200_OK)
                self.assertIn('javascript', js_resp.headers.get('Content-Type', ''))
                js_bytes = b''.join(js_resp.streaming_content) if js_resp.streaming else js_resp.content
                self.assertGreater(len(js_bytes), 50)

    def test_celery_app_and_periodic_schedules_remain_configured(self) -> None:
        self.assertEqual(celery_app.main, 'wholesale_distribution')
        self.assertIn('automation-scheduled-rules-hourly', settings.CELERY_BEAT_SCHEDULE)
        self.assertIn('analytics-scheduled-reports-daily', settings.CELERY_BEAT_SCHEDULE)


class DjangoAdminAndProductionCookieFlowTests(APITestCase):
    def setUp(self) -> None:
        self.superuser_password = 'SuperAdminPassword#2026'
        self.superuser = User.objects.create_superuser(
            email='sysadmin@vantix.test',
            password=self.superuser_password,
            first_name='System',
            last_name='Admin',
        )
        self.regular_user_password = 'RegularPassword#2026'
        self.regular_user = User.objects.create_user(
            email='staff@vantix.test',
            password=self.regular_user_password,
            first_name='Regular',
            last_name='User',
            email_verified=True,
        )

    def test_django_admin_requires_auth_renders_login_and_authenticates_superuser(self) -> None:
        browser = Client(enforce_csrf_checks=True)

        anon_admin = browser.get('/admin/')
        self.assertEqual(anon_admin.status_code, status.HTTP_302_FOUND)
        self.assertIn('/admin/login/', anon_admin['Location'])

        login_page = browser.get('/admin/login/')
        self.assertEqual(login_page.status_code, status.HTTP_200_OK)
        body = login_page.content.decode('utf-8')
        self.assertIn('Django administration', body)
        self.assertIn('csrfmiddlewaretoken', body)

        csrf_cookie = browser.cookies['csrftoken'].value

        # Non-staff user must NOT gain Django Admin access even with valid password
        blocked = browser.post(
            '/admin/login/',
            {
                'username': self.regular_user.email,
                'password': self.regular_user_password,
                'csrfmiddlewaretoken': csrf_cookie,
                'next': '/admin/',
            },
        )
        self.assertEqual(blocked.status_code, status.HTTP_200_OK)
        self.assertIn('correct email and password', blocked.content.decode('utf-8').lower())

        # Superuser login with CSRF token works on /admin/
        logged_in = browser.post(
            '/admin/login/',
            {
                'username': self.superuser.email,
                'password': self.superuser_password,
                'csrfmiddlewaretoken': browser.cookies['csrftoken'].value,
                'next': '/admin/',
            },
        )
        self.assertEqual(logged_in.status_code, status.HTTP_302_FOUND)
        self.assertEqual(logged_in['Location'], '/admin/')

        dashboard = browser.get('/admin/')
        self.assertEqual(dashboard.status_code, status.HTTP_200_OK)
        self.assertIn('Site administration', dashboard.content.decode('utf-8'))

        user_changelist = browser.get('/admin/accounts/user/')
        self.assertEqual(user_changelist.status_code, status.HTTP_200_OK)
        self.assertIn('sysadmin@vantix.test', user_changelist.content.decode('utf-8'))

    @override_settings(
        DEBUG=False,
        ALLOWED_HOSTS=['vantix.vercel.app', 'testserver'],
        SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO', 'https'),
        SECURE_SSL_REDIRECT=True,
        CSRF_COOKIE_SECURE=True,
        SESSION_COOKIE_SECURE=True,
        CSRF_TRUSTED_ORIGINS=['https://vantix.vercel.app'],
    )
    def test_production_https_cookie_auth_csrf_me_refresh_logout(self) -> None:
        client = Client(
            enforce_csrf_checks=True,
            HTTP_HOST='vantix.vercel.app',
            HTTP_X_FORWARDED_PROTO='https',
            HTTP_ORIGIN='https://vantix.vercel.app',
            HTTP_REFERER='https://vantix.vercel.app/login',
            secure=True,
        )

        # Proxy HTTPS health check must not trigger infinite redirect loop
        health_res = client.get('/api/v1/health/')
        self.assertEqual(health_res.status_code, status.HTTP_200_OK)

        # Unauthenticated /me returns 401
        unauth = client.get('/api/v1/auth/me/')
        self.assertEqual(unauth.status_code, status.HTTP_401_UNAUTHORIZED)

        # Login sets Secure HttpOnly JWT cookies + csrftoken
        login_res = client.post(
            '/api/v1/auth/login/',
            data={'email': self.superuser.email, 'password': self.superuser_password},
            content_type='application/json',
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        self.assertIn('vantix_access', client.cookies)
        self.assertIn('vantix_refresh', client.cookies)
        self.assertIn('csrftoken', client.cookies)
        self.assertTrue(client.cookies['vantix_access']['secure'])
        self.assertTrue(client.cookies['vantix_access']['httponly'])
        self.assertEqual(client.cookies['vantix_access']['samesite'], 'Lax')
        self.assertTrue(client.cookies['vantix_refresh']['secure'])
        self.assertTrue(client.cookies['vantix_refresh']['httponly'])

        # Authenticated GET /me succeeds via HttpOnly cookie
        me_res = client.get('/api/v1/auth/me/')
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)
        self.assertEqual(me_res.json()['user']['email'], self.superuser.email)

        # Refresh without CSRF header is blocked when enforce_csrf_checks=True
        csrf_blocked = client.post('/api/v1/auth/token/refresh/', data={}, content_type='application/json')
        self.assertEqual(csrf_blocked.status_code, status.HTTP_403_FORBIDDEN)

        # Refresh with CSRF token rotates JWT cookies
        csrf_token = client.cookies['csrftoken'].value
        refresh_res = client.post(
            '/api/v1/auth/token/refresh/',
            data={},
            content_type='application/json',
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(refresh_res.status_code, status.HTTP_200_OK)

        # Logout with CSRF clears cookies and revokes access
        csrf_token = client.cookies['csrftoken'].value
        logout_res = client.post(
            '/api/v1/auth/logout/',
            data={},
            content_type='application/json',
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)
        self.assertEqual(client.get('/api/v1/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)
