"""
Foundation & configuration tests for Django + Supabase PostgreSQL architecture.
Runs without requiring live network credentials.
"""

from pathlib import Path

from decouple import Config, RepositoryEnv
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files.storage import default_storage
from django.test import SimpleTestCase
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.tenancy.serializers import UpdateEmployeeSerializer, UpdateTenantSerializer
from shared.exceptions import custom_exception_handler
from shared.storage.django_backend import SupabaseDjangoStorage
from shared.utilities.db import build_supabase_postgres_config


def _make_memory_config(values: dict[str, object]):
    def _cfg(key: str, default=None, cast=None):
        val = values.get(key, default)
        if cast is not None and val is not None:
            return cast(val)
        return val

    return _cfg


class FoundationConfigTests(SimpleTestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    def test_postgresql_and_ssl_configured_without_sqlite_fallback(self) -> None:
        db_default = settings.DATABASES['default']
        self.assertEqual(db_default['ENGINE'], 'django.db.backends.postgresql')
        self.assertNotIn('sqlite', db_default['ENGINE'])
        self.assertEqual(db_default['OPTIONS'].get('sslmode'), 'require')

    def test_database_url_parses_supabase_transaction_pooler_settings(self) -> None:
        cfg = _make_memory_config(
            {
                'DATABASE_URL': 'postgresql://postgres.proj:secret123@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require',
            }
        )
        db = build_supabase_postgres_config(cfg)
        self.assertEqual(db['ENGINE'], 'django.db.backends.postgresql')
        self.assertEqual(db['HOST'], 'aws-0-ap-south-1.pooler.supabase.com')
        self.assertEqual(db['PORT'], '6543')
        self.assertEqual(db['USER'], 'postgres.proj')
        self.assertEqual(db['NAME'], 'postgres')
        self.assertEqual(db['CONN_MAX_AGE'], 0)
        self.assertEqual(db['DISABLE_SERVER_SIDE_CURSORS'], True)
        self.assertEqual(db['OPTIONS']['sslmode'], 'require')

    def test_conflicting_database_url_and_discrete_fields_raises(self) -> None:
        cfg = _make_memory_config(
            {
                'DATABASE_URL': 'postgresql://user:pass@db.example.supabase.co:5432/postgres',
                'DB_HOST': 'other-host.supabase.co',
            }
        )
        with self.assertRaises(ImproperlyConfigured):
            build_supabase_postgres_config(cfg)

    def test_local_filesystem_storage_and_media_root_prohibited(self) -> None:
        self.assertEqual(
            settings.STORAGES['default']['BACKEND'],
            'shared.storage.django_backend.SupabaseDjangoStorage',
        )
        self.assertIsInstance(default_storage, SupabaseDjangoStorage)
        self.assertFalse(getattr(settings, 'MEDIA_ROOT', None))
        with self.assertRaises(NotImplementedError):
            default_storage.path('tenants/tenant-1/products/item.png')

    def test_env_example_loads_expected_keys(self) -> None:
        env_example = Path(settings.BASE_DIR) / '.env.example'
        self.assertTrue(env_example.exists())

        env_cfg = Config(RepositoryEnv(str(env_example)))
        self.assertEqual(env_cfg('DJANGO_ENV'), 'development')
        self.assertEqual(env_cfg('DB_SSLMODE'), 'require')
        self.assertEqual(env_cfg('SUPABASE_STORAGE_BUCKET_PRIVATE'), 'business-private')
        self.assertEqual(env_cfg('SUPABASE_STORAGE_BUCKET_PUBLIC'), 'business-public')
        self.assertTrue(env_cfg('REDIS_URL'))

    def test_health_and_openapi_schema_endpoints(self) -> None:
        health_res = self.client.get('/api/v1/health/')
        self.assertEqual(health_res.status_code, status.HTTP_200_OK)
        health = health_res.json()
        self.assertEqual(health['status'], 'ok')
        self.assertEqual(health['apiVersion'], 'v1')
        self.assertEqual(health['databaseEngine'], 'django.db.backends.postgresql')
        self.assertEqual(
            health['storageBackend'],
            'shared.storage.django_backend.SupabaseDjangoStorage',
        )

        schema_res = self.client.get('/api/v1/schema/?format=json')
        self.assertEqual(schema_res.status_code, status.HTTP_200_OK)
        schema = schema_res.json()
        self.assertIn('openapi', schema)
        self.assertIn('/api/v1/health/', schema['paths'])

    def test_custom_exception_handler_normalizes_errors(self) -> None:
        exc = ValidationError({'tax_rate': ['Must be between 0 and 28.']})
        resp = custom_exception_handler(exc, {'view': None, 'request': None})
        self.assertIsNotNone(resp)
        assert resp is not None
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(resp.data['code'], 'INVALID')
        self.assertEqual(resp.data['message'], 'Must be between 0 and 28.')
        self.assertEqual(resp.data['fieldErrors'], {'tax_rate': 'Must be between 0 and 28.'})

    def test_openapi_schema_includes_dual_jwt_security_and_enum_overrides(self) -> None:
        schema_res = self.client.get('/api/v1/schema/?format=json')
        self.assertEqual(schema_res.status_code, status.HTTP_200_OK)
        schema = schema_res.json()
        security_schemes = schema['components']['securitySchemes']
        self.assertIn('jwtBearerAuth', security_schemes)
        self.assertIn('jwtCookieAuth', security_schemes)

        schemas = schema['components']['schemas']
        self.assertIn('TenantStatusEnum', schemas)
        self.assertIn('ActiveInactiveStatusEnum', schemas)

        paths = schema['paths']
        self.assertIn('/api/v1/auth/logout/', paths)
        self.assertIn('/api/v1/auth/token/refresh/', paths)
        self.assertIn('/api/v1/tenants/{tenant_id}/employees/', paths)
        self.assertIn('/api/v1/tenants/{tenant_id}/employees/{employee_id}/', paths)

    def test_update_tenant_serializer_validation_and_protected_fields(self) -> None:
        valid = UpdateTenantSerializer(
            data={
                'email': 'ops@apex.example',
                'website': 'https://apex.example',
                'logo_url': 'tenants/t1/logo.png',
                'address': {'city': 'Mumbai', 'country': 'India'},
                'registration': {
                    'tax_registration_type': 'Regular GST',
                    'gstin': '27ABCDE1234F1Z5',
                    'pan': 'ABCDE1234F',
                },
            }
        )
        self.assertTrue(valid.is_valid(), valid.errors)
        self.assertEqual(valid.validated_data['city'], 'Mumbai')
        self.assertEqual(valid.validated_data['gstin'], '27ABCDE1234F1Z5')

        for bad_payload, bad_key in [
            ({'logo_url': 'data:image/png;base64,AAAA'}, 'logo_url'),
            ({'plan_name': 'Enterprise'}, 'plan_name'),
            ({'owner_id': '00000000-0000-0000-0000-000000000001'}, 'owner_id'),
            ({'status': 'suspended'}, 'status'),
            ({'gstin': 'INVALID-GST'}, 'gstin'),
            ({'tax_registration_type': 'Unregistered', 'gstin': '27ABCDE1234F1Z5'}, 'gstin'),
            ({'unexpected_key': 'value'}, 'unexpected_key'),
        ]:
            ser = UpdateTenantSerializer(data=bad_payload)
            self.assertFalse(ser.is_valid())
            self.assertIn(bad_key, ser.errors)

    def test_update_employee_serializer_splits_full_name_and_blocks_protected_fields(self) -> None:
        valid = UpdateEmployeeSerializer(
            data={
                'full_name': 'Aarav Patel',
                'phone': '+91 9876543210',
                'department': 'Logistics',
            }
        )
        self.assertTrue(valid.is_valid(), valid.errors)
        self.assertEqual(valid.validated_data['first_name'], 'Aarav')
        self.assertEqual(valid.validated_data['last_name'], 'Patel')
        self.assertEqual(valid.validated_data['phone'], '+91 9876543210')

        blank_name = UpdateEmployeeSerializer(data={'full_name': '   '})
        self.assertFalse(blank_name.is_valid())
        self.assertIn('full_name', blank_name.errors)

        for protected_key in ('email', 'is_platform_admin', 'is_owner', 'status'):
            blocked = UpdateEmployeeSerializer(data={protected_key: 'override'})
            self.assertFalse(blocked.is_valid())
            self.assertIn(protected_key, blocked.errors)
