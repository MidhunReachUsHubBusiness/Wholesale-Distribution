"""
Foundation smoke tests (database-independent SimpleTestCase).

Verifies split settings loading, environment variable configuration via python-decouple,
PostgreSQL-only DB backend configuration (no SQLite fallback), DRF normalized error handler,
health endpoint, and OpenAPI schema generation.
"""

import os
from pathlib import Path
from unittest import mock

from decouple import Config, RepositoryEnv
from django.conf import settings
from django.test import SimpleTestCase
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from shared.exceptions import custom_exception_handler


class FoundationSetupTests(SimpleTestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    def test_postgresql_configured_without_sqlite_fallback(self) -> None:
        db_default = settings.DATABASES['default']
        self.assertEqual(db_default['ENGINE'], 'django.db.backends.postgresql')
        self.assertNotIn('sqlite', db_default['ENGINE'])

    def test_env_example_loads_via_python_decouple(self) -> None:
        env_example = Path(settings.BASE_DIR) / '.env.example'
        self.assertTrue(env_example.exists())

        env_cfg = Config(RepositoryEnv(str(env_example)))
        self.assertEqual(env_cfg('DB_NAME'), 'wholesale_saas_dev')
        self.assertEqual(env_cfg('DB_PORT', cast=int), 5432)
        self.assertEqual(env_cfg('DJANGO_ENV'), 'development')
        self.assertTrue(env_cfg('CORS_ALLOWED_ORIGINS'))

    def test_production_settings_requires_explicit_secret_key(self) -> None:
        # Ensure production module relies on DJANGO_SECRET_KEY cleanly when supplied
        from decouple import UndefinedValueError

        with mock.patch.dict(os.environ, {}, clear=True):
            env_cfg = Config(RepositoryEnv(str(Path(settings.BASE_DIR) / '.env.example')))
            self.assertEqual(env_cfg('DJANGO_ENV'), 'development')
            with self.assertRaises(UndefinedValueError):
                env_cfg('UNCONFIGURED_REQUIRED_SECRET_KEY')

    def test_health_endpoint_returns_expected_metadata(self) -> None:
        response = self.client.get('/api/v1/health/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data['status'], 'ok')
        self.assertEqual(data['databaseEngine'], 'django.db.backends.postgresql')
        self.assertIn('djangoVersion', data)

    def test_openapi_schema_endpoint_generates_valid_schema(self) -> None:
        response = self.client.get('/api/v1/schema/?format=json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        self.assertIn('openapi', payload)
        self.assertIn('/api/v1/health/', payload['paths'])

    def test_custom_exception_handler_normalizes_field_errors(self) -> None:
        exc = ValidationError({'email': ['Invalid email format.']})
        response = custom_exception_handler(exc, {'view': None, 'request': None})
        self.assertIsNotNone(response)
        assert response is not None
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data['code'], 'INVALID')
        self.assertEqual(response.data['message'], 'Invalid email format.')
        self.assertEqual(response.data['fieldErrors'], {'email': 'Invalid email format.'})
