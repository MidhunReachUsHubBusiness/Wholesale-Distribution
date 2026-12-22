"""
Unit tests for centralized SupabaseStorageService using a mocked Supabase SDK client.
Covers uploads, downloads, deletions, existence/metadata, signed upload/download URLs,
tenant path isolation, MIME/size/Pillow validation, and unauthorized access blocks.
"""

from io import BytesIO
from unittest.mock import MagicMock

from django.test import SimpleTestCase, override_settings
from PIL import Image

from shared.exceptions import (
    StorageConfigError,
    StoragePermissionError,
    StorageSecurityError,
    StorageValidationError,
)
from shared.storage import SupabaseStorageService


def _make_png_bytes(size: tuple[int, int] = (24, 24)) -> bytes:
    buf = BytesIO()
    img = Image.new('RGB', size, color=(34, 139, 34))
    img.save(buf, format='PNG')
    return buf.getvalue()


def _make_mock_supabase_client():
    client = MagicMock()
    bucket_api = MagicMock()
    client.storage.from_.return_value = bucket_api
    bucket_api.upload.return_value = {'path': 'mocked/path.png'}
    bucket_api.download.return_value = b'%PDF-1.4-mock'
    bucket_api.exists.return_value = True
    bucket_api.info.return_value = {'size': 1024, 'contentType': 'application/pdf'}
    bucket_api.remove.return_value = [{'name': 'deleted'}]
    bucket_api.create_signed_url.return_value = {
        'signedURL': 'https://proj.supabase.co/storage/v1/object/sign/business-private/path?token=abc',
    }
    bucket_api.create_signed_upload_url.return_value = {
        'signed_url': 'https://proj.supabase.co/storage/v1/object/upload/sign/business-private/path?token=up123',
        'token': 'up123',
        'path': 'tenants/tenant-1/invoices/2026/12/sample.pdf',
    }
    bucket_api.get_public_url.return_value = (
        'https://proj.supabase.co/storage/v1/object/public/business-public/tenants/tenant-1/brands/logo.png'
    )
    return client, bucket_api


@override_settings(
    SUPABASE_URL='',
    SUPABASE_SERVICE_ROLE_KEY='',
    SUPABASE_STORAGE_BUCKET_PRIVATE='business-private',
    SUPABASE_STORAGE_BUCKET_PUBLIC='business-public',
)
class SupabaseStorageUnitTests(SimpleTestCase):
    def test_missing_credentials_raises_explicit_config_error(self) -> None:
        svc = SupabaseStorageService()
        with self.assertRaises(StorageConfigError):
            svc.file_exists(
                tenant_id='tenant-1',
                bucket='business-private',
                path='tenants/tenant-1/invoices/test.pdf',
            )

    def test_upload_image_builds_tenant_path_validates_pillow_and_returns_metadata(self) -> None:
        mock_client, bucket_api = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)
        png_bytes = _make_png_bytes()

        meta = svc.upload_file(
            tenant_id='tenant-1',
            category='products',
            filename='SKU 100 Hero!.PNG',
            file_obj=png_bytes,
            content_type='image/png',
            uploaded_by_id='user-owner-1',
            associated_model='products.Product',
            associated_object_id='prod-1',
        )

        self.assertEqual(meta.storage_bucket, 'business-private')
        self.assertEqual(meta.visibility, 'private')
        self.assertEqual(meta.upload_status, 'verified')
        self.assertEqual(meta.content_type, 'image/png')
        self.assertEqual(meta.file_size, len(png_bytes))
        self.assertEqual(len(meta.checksum_sha256), 64)
        self.assertTrue(meta.storage_path.startswith('tenants/tenant-1/products/'))
        self.assertTrue(meta.storage_path.endswith('.png'))
        self.assertEqual(meta.uploaded_by_id, 'user-owner-1')

        mock_client.storage.from_.assert_called_with('business-private')
        bucket_api.upload.assert_called_once()

    def test_direct_upload_signed_url_and_verification(self) -> None:
        mock_client, bucket_api = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)

        auth = svc.create_signed_upload_url(
            tenant_id='tenant-2',
            category='invoices',
            filename='INV-2026-009.pdf',
            content_type='application/pdf',
            file_size=4096,
            uploaded_by_id='user-2',
        )

        self.assertEqual(auth.bucket, 'business-private')
        self.assertTrue(auth.path.startswith('tenants/tenant-2/invoices/'))
        self.assertEqual(auth.metadata.upload_status, 'pending_upload')
        self.assertTrue(auth.signed_url.startswith('https://'))
        self.assertEqual(auth.token, 'up123')

        info = svc.verify_direct_upload(
            tenant_id='tenant-2',
            bucket=auth.bucket,
            path=auth.path,
            category='invoices',
        )
        self.assertEqual(info['size'], 1024)
        bucket_api.exists.assert_called_once_with(auth.path)
        bucket_api.info.assert_called_once_with(auth.path)

    def test_signed_download_download_exists_metadata_and_delete(self) -> None:
        mock_client, bucket_api = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)
        target_path = 'tenants/tenant-1/invoices/2026/12/inv1.pdf'

        signed = svc.create_signed_download_url(
            tenant_id='tenant-1',
            bucket='business-private',
            path=target_path,
            expires_in=120,
            download_filename='INV-1.pdf',
        )
        self.assertIn('token=abc', signed)
        bucket_api.create_signed_url.assert_called_once_with(
            target_path,
            120,
            options={'download': 'INV-1.pdf'},
        )

        raw = svc.download_file(tenant_id='tenant-1', bucket='business-private', path=target_path)
        self.assertEqual(raw, b'%PDF-1.4-mock')
        self.assertTrue(
            svc.file_exists(tenant_id='tenant-1', bucket='business-private', path=target_path)
        )
        svc.delete_file(tenant_id='tenant-1', bucket='business-private', path=target_path)
        bucket_api.remove.assert_called_once_with([target_path])

    def test_cross_tenant_and_traversal_access_rejected(self) -> None:
        mock_client, _ = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)

        with self.assertRaises(StoragePermissionError):
            svc.create_signed_download_url(
                tenant_id='tenant-2',
                bucket='business-private',
                path='tenants/tenant-1/invoices/2026/12/secret.pdf',
            )

        with self.assertRaises(StoragePermissionError):
            svc.delete_file(
                tenant_id='tenant-2',
                bucket='business-private',
                path='tenants/tenant-1/invoices/2026/12/secret.pdf',
            )

        with self.assertRaises(StorageSecurityError):
            svc.download_file(
                tenant_id='tenant-1',
                bucket='business-private',
                path='tenants/tenant-1/../../etc/passwd',
            )

    def test_private_bucket_blocks_public_url_while_public_bucket_allows(self) -> None:
        mock_client, _ = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)

        with self.assertRaises(StorageSecurityError):
            svc.get_public_url(
                bucket='business-private',
                path='tenants/tenant-1/invoices/2026/12/secret.pdf',
            )

        public_url = svc.get_public_url(
            bucket='business-public',
            path='tenants/tenant-1/brands/logo.png',
        )
        self.assertIn('/business-public/', public_url)

    def test_validation_rejects_svg_corrupt_image_extension_mismatch_and_oversize(self) -> None:
        mock_client, _ = _make_mock_supabase_client()
        svc = SupabaseStorageService(client=mock_client)

        # SVG disallowed (XSS prevention)
        with self.assertRaises(StorageValidationError):
            svc.upload_file(
                tenant_id='tenant-1',
                category='products',
                filename='malicious.svg',
                file_obj=b'<svg></svg>',
                content_type='image/svg+xml',
            )

        # Non-PNG bytes disguised with .png + image/png
        with self.assertRaises(StorageValidationError):
            svc.upload_file(
                tenant_id='tenant-1',
                category='products',
                filename='fake.png',
                file_obj=b'not a real png payload',
                content_type='image/png',
            )

        # Extension mismatch (.jpg declared as image/png)
        with self.assertRaises(StorageValidationError):
            svc.validate_metadata_constraints(
                category='products',
                filename='photo.jpg',
                content_type='image/png',
                file_size=1024,
            )

        # Oversize for brand category (limit 2 MB)
        with self.assertRaises(StorageValidationError):
            svc.validate_metadata_constraints(
                category='brands',
                filename='huge.png',
                content_type='image/png',
                file_size=5 * 1024 * 1024,
            )
