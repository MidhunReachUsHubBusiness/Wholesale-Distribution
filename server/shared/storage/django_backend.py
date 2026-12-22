"""
Django Storage backend bound to Supabase Storage.

Prevents Django from ever saving business files onto local server disk or `MEDIA_ROOT`.
"""

from io import BytesIO
import mimetypes
from typing import Any, Optional

from django.conf import settings
from django.core.files.base import ContentFile, File
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible

from .service import SupabaseStorageService


@deconstructible
class SupabaseDjangoStorage(Storage):
    """
    Minimal Django Storage interface forwarding operations to `SupabaseStorageService`.

    Explicitly blocks `path()` so local filesystem access fails loudly rather than
    persisting files inside local project directories.
    """

    def __init__(self, bucket_name: Optional[str] = None) -> None:
        self._bucket_name = bucket_name

    @property
    def bucket_name(self) -> str:
        return self._bucket_name or getattr(
            settings,
            'SUPABASE_STORAGE_BUCKET_PRIVATE',
            'business-private',
        )

    @staticmethod
    def _extract_tenant_from_name(name: str) -> str:
        parts = str(name).replace('\\', '/').lstrip('/').split('/')
        if len(parts) >= 3 and parts[0] == 'tenants':
            return parts[1]
        raise ValueError('Storage object name must carry a validated tenants/{tenant_id}/... prefix.')

    def _open(self, name: str, mode: str = 'rb') -> File[bytes]:
        tenant_id = self._extract_tenant_from_name(name)
        data = SupabaseStorageService().download_file(
            tenant_id=tenant_id,
            bucket=self.bucket_name,
            path=name,
        )
        return ContentFile(data, name=name)

    def _save(self, name: str, content: File[Any]) -> str:
        tenant_id = self._extract_tenant_from_name(name)
        parts = str(name).replace('\\', '/').lstrip('/').split('/')
        category = parts[2].replace('-', '_') if len(parts) > 2 else 'business_docs'
        filename = parts[-1]
        content_type = getattr(content, 'content_type', None) or (
            mimetypes.guess_type(filename)[0] or 'application/octet-stream'
        )
        raw = content.read()
        result = SupabaseStorageService().upload_file(
            tenant_id=tenant_id,
            category=category,
            filename=filename,
            file_obj=BytesIO(raw),
            content_type=content_type,
        )
        return result.storage_path

    def delete(self, name: str) -> None:
        tenant_id = self._extract_tenant_from_name(name)
        SupabaseStorageService().delete_file(
            tenant_id=tenant_id,
            bucket=self.bucket_name,
            path=name,
        )

    def exists(self, name: str) -> bool:
        tenant_id = self._extract_tenant_from_name(name)
        return SupabaseStorageService().file_exists(
            tenant_id=tenant_id,
            bucket=self.bucket_name,
            path=name,
        )

    def size(self, name: str) -> int:
        tenant_id = self._extract_tenant_from_name(name)
        info = SupabaseStorageService().get_file_metadata(
            tenant_id=tenant_id,
            bucket=self.bucket_name,
            path=name,
        )
        return int(info.get('size') or info.get('metadata', {}).get('size') or 0)

    def url(self, name: str) -> str:
        tenant_id = self._extract_tenant_from_name(name)
        return SupabaseStorageService().create_signed_download_url(
            tenant_id=tenant_id,
            bucket=self.bucket_name,
            path=name,
        )

    def path(self, name: str) -> str:
        raise NotImplementedError(
            'Local filesystem paths are prohibited; all persistent objects live in Supabase Storage.'
        )
