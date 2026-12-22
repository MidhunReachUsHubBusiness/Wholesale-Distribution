"""
Centralized constants, tenant-aware path policies, MIME allowlists, and size limits
for Supabase Storage integration.
"""

from dataclasses import dataclass
from typing import Literal

StorageVisibility = Literal['private', 'public']
UploadStatus = Literal['pending_upload', 'verified', 'failed', 'deleted']

MB = 1024 * 1024

IMAGE_MIME_TYPES: frozenset[str] = frozenset({'image/jpeg', 'image/png', 'image/webp'})
DOCUMENT_MIME_TYPES: frozenset[str] = frozenset(
    {
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
    }
)
SPREADSHEET_AND_REPORT_MIME_TYPES: frozenset[str] = frozenset(
    {
        'text/csv',
        'application/csv',
        'application/json',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }
)

MIME_EXTENSION_MAP: dict[str, frozenset[str]] = {
    'image/jpeg': frozenset({'.jpg', '.jpeg'}),
    'image/png': frozenset({'.png'}),
    'image/webp': frozenset({'.webp'}),
    'application/pdf': frozenset({'.pdf'}),
    'text/csv': frozenset({'.csv'}),
    'application/csv': frozenset({'.csv'}),
    'application/json': frozenset({'.json'}),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': frozenset({'.xlsx'}),
}

PILLOW_FORMAT_TO_MIME: dict[str, frozenset[str]] = {
    'JPEG': frozenset({'image/jpeg'}),
    'PNG': frozenset({'image/png'}),
    'WEBP': frozenset({'image/webp'}),
}


@dataclass(frozen=True)
class StorageCategorySpec:
    folder: str
    allowed_mime_types: frozenset[str]
    max_size_bytes: int
    default_visibility: StorageVisibility = 'private'
    validate_image_bytes: bool = False


STORAGE_CATEGORIES: dict[str, StorageCategorySpec] = {
    'products': StorageCategorySpec(
        folder='products',
        allowed_mime_types=IMAGE_MIME_TYPES,
        max_size_bytes=5 * MB,
        default_visibility='private',
        validate_image_bytes=True,
    ),
    'brands': StorageCategorySpec(
        folder='brands',
        allowed_mime_types=IMAGE_MIME_TYPES,
        max_size_bytes=2 * MB,
        default_visibility='public',
        validate_image_bytes=True,
    ),
    'employees': StorageCategorySpec(
        folder='employees',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=10 * MB,
        default_visibility='private',
        validate_image_bytes=True,
    ),
    'customers': StorageCategorySpec(
        folder='customers',
        allowed_mime_types=DOCUMENT_MIME_TYPES | SPREADSHEET_AND_REPORT_MIME_TYPES,
        max_size_bytes=10 * MB,
        default_visibility='private',
    ),
    'suppliers': StorageCategorySpec(
        folder='suppliers',
        allowed_mime_types=DOCUMENT_MIME_TYPES | SPREADSHEET_AND_REPORT_MIME_TYPES,
        max_size_bytes=10 * MB,
        default_visibility='private',
    ),
    'purchases': StorageCategorySpec(
        folder='purchases',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
    'sales': StorageCategorySpec(
        folder='sales',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
    'invoices': StorageCategorySpec(
        folder='invoices',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
    'returns': StorageCategorySpec(
        folder='returns',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
    'expenses': StorageCategorySpec(
        folder='expenses',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=10 * MB,
        default_visibility='private',
    ),
    'deliveries': StorageCategorySpec(
        folder='deliveries',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=10 * MB,
        default_visibility='private',
    ),
    'bank_statements': StorageCategorySpec(
        folder='bank-statements',
        allowed_mime_types=frozenset(
            {
                'text/csv',
                'application/csv',
                'application/pdf',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            }
        ),
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
    'reports': StorageCategorySpec(
        folder='reports',
        allowed_mime_types=SPREADSHEET_AND_REPORT_MIME_TYPES,
        max_size_bytes=25 * MB,
        default_visibility='private',
    ),
    'business_docs': StorageCategorySpec(
        folder='business-docs',
        allowed_mime_types=DOCUMENT_MIME_TYPES,
        max_size_bytes=15 * MB,
        default_visibility='private',
    ),
}
