"""
Centralized Supabase Storage Service using the official `supabase` Python SDK (`storage3`).

Integration Choice:
- Uses `supabase.create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).storage.from_(bucket)`
  (`supabase==2.34.3` / `storage3==2.34.3`) rather than adding separate S3 libraries, keeping
  Supabase service-role authentication, bucket management, and signed upload/download flows
  consistent under a single maintained SDK.
- All file operations validate tenant prefix isolation, MIME/extension allowlists, file sizes,
  and in-memory image integrity (Pillow) without storing any file persistently on local disk.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
from io import BytesIO
from pathlib import PurePosixPath
import re
from typing import Any, BinaryIO, Optional
import uuid

from django.conf import settings
from PIL import Image, UnidentifiedImageError
from storage3.exceptions import StorageApiError, StorageException
from supabase import Client, create_client

from shared.exceptions import (
    StorageConfigError,
    StorageOperationError,
    StoragePermissionError,
    StorageSecurityError,
    StorageValidationError,
)
from .constants import (
    IMAGE_MIME_TYPES,
    MIME_EXTENSION_MAP,
    PILLOW_FORMAT_TO_MIME,
    STORAGE_CATEGORIES,
    StorageCategorySpec,
    StorageVisibility,
)
from .metadata import StoredFileMetadataRecord

_SAFE_TENANT_RE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
_SAFE_SEGMENT_RE = re.compile(r'[^A-Za-z0-9._-]+')


@dataclass(frozen=True)
class SignedUploadAuthorization:
    bucket: str
    path: str
    signed_url: str
    token: str
    metadata: StoredFileMetadataRecord


class SupabaseStorageService:
    """Centralized multi-tenant Supabase Storage service (private-first)."""

    def __init__(self, client: Optional[Client] = None) -> None:
        self._client = client

    def _get_client(self) -> Client:
        if self._client is not None:
            return self._client

        supabase_url = str(getattr(settings, 'SUPABASE_URL', '') or '').strip()
        service_role_key = str(getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or '').strip()
        if not supabase_url or not service_role_key:
            raise StorageConfigError(
                'Supabase Storage is not configured. Set SUPABASE_URL and '
                'SUPABASE_SERVICE_ROLE_KEY in environment settings.'
            )

        self._client = create_client(supabase_url, service_role_key)
        return self._client

    def _get_bucket_client(self, bucket_name: str) -> Any:
        return self._get_client().storage.from_(bucket_name)

    def resolve_bucket(
        self,
        category: str,
        visibility: Optional[StorageVisibility] = None,
    ) -> tuple[str, StorageVisibility]:
        spec = self.get_category_spec(category)
        effective_visibility: StorageVisibility = visibility or spec.default_visibility
        if effective_visibility == 'public':
            bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET_PUBLIC', 'business-public')
            return bucket, 'public'
        bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET_PRIVATE', 'business-private')
        return bucket, 'private'

    @staticmethod
    def get_category_spec(category: str) -> StorageCategorySpec:
        spec = STORAGE_CATEGORIES.get(category)
        if spec is None:
            raise StorageValidationError(f'Unsupported storage category "{category}".')
        return spec

    @staticmethod
    def normalize_tenant_id(tenant_id: str) -> str:
        raw = str(tenant_id or '').strip()
        if not raw or not _SAFE_TENANT_RE.match(raw):
            raise StorageValidationError('Invalid tenant identifier for storage operation.')
        return raw

    @staticmethod
    def sanitize_filename(original_filename: str) -> tuple[str, str]:
        base = PurePosixPath(str(original_filename or '').replace('\\', '/')).name
        if not base or base in ('.', '..'):
            raise StorageValidationError('A valid filename with an extension is required.')

        suffix = PurePosixPath(base).suffix.lower()
        stem = PurePosixPath(base).stem
        clean_stem = _SAFE_SEGMENT_RE.sub('-', stem).strip('-.')[:80] or 'file'
        if not suffix:
            raise StorageValidationError('Uploaded file must include a valid file extension.')
        return f'{clean_stem}{suffix}', suffix

    def build_object_path(
        self,
        tenant_id: str,
        category: str,
        original_filename: str,
        now: Optional[datetime] = None,
    ) -> tuple[str, str]:
        clean_tenant = self.normalize_tenant_id(tenant_id)
        spec = self.get_category_spec(category)
        clean_name, _ = self.sanitize_filename(original_filename)
        ts = now or datetime.now(timezone.utc)
        stored_filename = f'{uuid.uuid4().hex[:16]}_{clean_name}'
        object_path = (
            f'tenants/{clean_tenant}/{spec.folder}/{ts:%Y}/{ts:%m}/{stored_filename}'
        )
        return object_path, stored_filename

    def assert_path_belongs_to_tenant(self, path: str, tenant_id: str) -> str:
        clean_tenant = self.normalize_tenant_id(tenant_id)
        normalized = str(path or '').replace('\\', '/').lstrip('/')
        if not normalized or '..' in normalized.split('/'):
            raise StorageSecurityError('Path traversal or empty storage path is prohibited.')

        expected_prefix = f'tenants/{clean_tenant}/'
        if not normalized.startswith(expected_prefix):
            raise StoragePermissionError(
                'Access denied: object path does not belong to the authorized tenant.'
            )
        return normalized

    def validate_metadata_constraints(
        self,
        category: str,
        filename: str,
        content_type: str,
        file_size: int,
    ) -> tuple[str, str]:
        spec = self.get_category_spec(category)
        clean_name, ext = self.sanitize_filename(filename)
        normalized_mime = str(content_type or '').split(';')[0].strip().lower()

        if normalized_mime not in spec.allowed_mime_types:
            raise StorageValidationError(
                f'Content type "{normalized_mime}" is not allowed for category "{category}".'
            )

        allowed_exts = MIME_EXTENSION_MAP.get(normalized_mime, frozenset())
        if ext not in allowed_exts:
            raise StorageValidationError(
                f'File extension "{ext}" does not match content type "{normalized_mime}".'
            )

        if file_size <= 0:
            raise StorageValidationError('Uploaded file cannot be empty.')

        if file_size > spec.max_size_bytes:
            raise StorageValidationError(
                f'File size ({file_size} bytes) exceeds category limit ({spec.max_size_bytes} bytes).'
            )

        return clean_name, normalized_mime

    def _read_and_validate_bytes(
        self,
        category: str,
        filename: str,
        file_obj: bytes | BinaryIO,
        content_type: str,
    ) -> tuple[bytes, str, str, str]:
        if isinstance(file_obj, (bytes, bytearray)):
            raw_bytes = bytes(file_obj)
        else:
            raw_bytes = file_obj.read()

        clean_name, normalized_mime = self.validate_metadata_constraints(
            category=category,
            filename=filename,
            content_type=content_type,
            file_size=len(raw_bytes),
        )

        spec = self.get_category_spec(category)
        if spec.validate_image_bytes and normalized_mime in IMAGE_MIME_TYPES:
            try:
                with Image.open(BytesIO(raw_bytes)) as img:
                    img.verify()
                    detected_format = (img.format or '').upper()
            except (UnidentifiedImageError, OSError) as exc:
                raise StorageValidationError('Uploaded image file is corrupt or invalid.') from exc

            expected_mimes = PILLOW_FORMAT_TO_MIME.get(detected_format, frozenset())
            if normalized_mime not in expected_mimes:
                raise StorageValidationError(
                    f'Image payload format ({detected_format or "unknown"}) does not match "{normalized_mime}".'
                )

        checksum = hashlib.sha256(raw_bytes).hexdigest()
        return raw_bytes, clean_name, normalized_mime, checksum

    def upload_file(
        self,
        *,
        tenant_id: str,
        category: str,
        filename: str,
        file_obj: bytes | BinaryIO,
        content_type: str,
        uploaded_by_id: Optional[str] = None,
        associated_model: str = '',
        associated_object_id: str = '',
        visibility: Optional[StorageVisibility] = None,
        upsert: bool = False,
    ) -> StoredFileMetadataRecord:
        raw_bytes, _, normalized_mime, checksum = self._read_and_validate_bytes(
            category=category,
            filename=filename,
            file_obj=file_obj,
            content_type=content_type,
        )
        bucket_name, effective_visibility = self.resolve_bucket(category, visibility)
        object_path, stored_filename = self.build_object_path(tenant_id, category, filename)

        try:
            self._get_bucket_client(bucket_name).upload(
                object_path,
                raw_bytes,
                file_options={
                    'content-type': normalized_mime,
                    'upsert': 'true' if upsert else 'false',
                    'cache-control': '3600',
                },
            )
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Supabase Storage upload failed: {exc}') from exc

        return StoredFileMetadataRecord(
            tenant_id=self.normalize_tenant_id(tenant_id),
            original_filename=PurePosixPath(filename.replace('\\', '/')).name,
            stored_filename=stored_filename,
            storage_bucket=bucket_name,
            storage_path=object_path,
            content_type=normalized_mime,
            file_size=len(raw_bytes),
            checksum_sha256=checksum,
            category=category,
            visibility=effective_visibility,
            upload_status='verified',
            uploaded_by_id=uploaded_by_id,
            associated_model=associated_model,
            associated_object_id=associated_object_id,
        )

    def create_signed_upload_url(
        self,
        *,
        tenant_id: str,
        category: str,
        filename: str,
        content_type: str,
        file_size: int,
        uploaded_by_id: Optional[str] = None,
        associated_model: str = '',
        associated_object_id: str = '',
        visibility: Optional[StorageVisibility] = None,
    ) -> SignedUploadAuthorization:
        _, normalized_mime = self.validate_metadata_constraints(
            category=category,
            filename=filename,
            content_type=content_type,
            file_size=file_size,
        )
        bucket_name, effective_visibility = self.resolve_bucket(category, visibility)
        object_path, stored_filename = self.build_object_path(tenant_id, category, filename)

        try:
            signed_resp = self._get_bucket_client(bucket_name).create_signed_upload_url(
                object_path,
                options={'upsert': 'false'},
            )
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(
                f'Could not create Supabase signed upload URL: {exc}'
            ) from exc

        signed_url = str(signed_resp.get('signed_url') or signed_resp.get('signedUrl') or '')
        token = str(signed_resp.get('token') or '')
        if not signed_url or not token:
            raise StorageOperationError('Supabase returned an incomplete signed upload URL response.')

        metadata = StoredFileMetadataRecord(
            tenant_id=self.normalize_tenant_id(tenant_id),
            original_filename=PurePosixPath(filename.replace('\\', '/')).name,
            stored_filename=stored_filename,
            storage_bucket=bucket_name,
            storage_path=object_path,
            content_type=normalized_mime,
            file_size=file_size,
            category=category,
            visibility=effective_visibility,
            upload_status='pending_upload',
            uploaded_by_id=uploaded_by_id,
            associated_model=associated_model,
            associated_object_id=associated_object_id,
        )
        return SignedUploadAuthorization(
            bucket=bucket_name,
            path=object_path,
            signed_url=signed_url,
            token=token,
            metadata=metadata,
        )

    def verify_direct_upload(
        self,
        *,
        tenant_id: str,
        bucket: str,
        path: str,
        category: str,
    ) -> dict[str, Any]:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        if not self.file_exists(tenant_id=tenant_id, bucket=bucket, path=safe_path):
            raise StorageValidationError(
                'Direct upload object was not found in Supabase Storage.'
            )

        info = self.get_file_metadata(tenant_id=tenant_id, bucket=bucket, path=safe_path)
        size = int(info.get('size') or info.get('metadata', {}).get('size') or 0)
        spec = self.get_category_spec(category)
        if size <= 0 or size > spec.max_size_bytes:
            raise StorageValidationError(
                'Uploaded object failed post-upload size verification.'
            )
        return info

    def create_signed_download_url(
        self,
        *,
        tenant_id: str,
        bucket: str,
        path: str,
        expires_in: Optional[int] = None,
        download_filename: Optional[str] = None,
    ) -> str:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        ttl = int(
            expires_in
            if expires_in is not None
            else getattr(settings, 'SUPABASE_SIGNED_URL_EXPIRES_SECONDS', 300)
        )
        if ttl <= 0 or ttl > 3600:
            raise StorageValidationError('Signed download URL expiry must be between 1 and 3600 seconds.')

        options = {'download': download_filename} if download_filename else None
        try:
            resp = self._get_bucket_client(bucket).create_signed_url(
                safe_path,
                ttl,
                options=options,
            )
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Could not generate signed download URL: {exc}') from exc

        signed_url = str(resp.get('signedURL') or resp.get('signedUrl') or '')
        if not signed_url:
            raise StorageOperationError('Supabase returned an empty signed download URL.')
        return signed_url

    def download_file(self, *, tenant_id: str, bucket: str, path: str) -> bytes:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        try:
            data = self._get_bucket_client(bucket).download(safe_path)
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Supabase Storage download failed: {exc}') from exc
        return bytes(data)

    def delete_file(self, *, tenant_id: str, bucket: str, path: str) -> list[dict[str, Any]]:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        try:
            return self._get_bucket_client(bucket).remove([safe_path])
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Supabase Storage delete failed: {exc}') from exc

    def file_exists(self, *, tenant_id: str, bucket: str, path: str) -> bool:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        try:
            return bool(self._get_bucket_client(bucket).exists(safe_path))
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Supabase Storage existence check failed: {exc}') from exc

    def get_file_metadata(self, *, tenant_id: str, bucket: str, path: str) -> dict[str, Any]:
        safe_path = self.assert_path_belongs_to_tenant(path, tenant_id)
        try:
            return dict(self._get_bucket_client(bucket).info(safe_path))
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Supabase Storage metadata retrieval failed: {exc}') from exc

    def get_public_url(self, *, bucket: str, path: str) -> str:
        public_bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET_PUBLIC', 'business-public')
        if bucket != public_bucket:
            raise StorageSecurityError(
                'Public URLs cannot be issued for private buckets; generate a signed download URL instead.'
            )
        normalized = str(path or '').replace('\\', '/').lstrip('/')
        if not normalized or '..' in normalized.split('/'):
            raise StorageSecurityError('Unsafe storage path blocked.')
        try:
            return str(self._get_bucket_client(bucket).get_public_url(normalized))
        except (StorageApiError, StorageException) as exc:
            raise StorageOperationError(f'Could not build public URL: {exc}') from exc
