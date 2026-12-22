from datetime import date
import json
from typing import Callable

from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, transaction
from django.utils import timezone

from shared.exceptions import AppBaseException
from shared.storage.constants import StorageVisibility
from shared.storage.service import SignedUploadAuthorization, SupabaseStorageService

from .models import DocumentSequence, IdempotencyRecord, PlatformSetting, StoredFile

CATEGORY_WRITE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    'products': ('products.create', 'products.update'),
    'brands': ('products.create', 'products.update'),
    'employees': (),
    'customers': ('customers.create', 'customers.update'),
    'suppliers': ('suppliers.create', 'suppliers.update'),
    'purchases': ('purchases.create_order', 'purchases.receive_goods', 'purchases.manage_bills'),
    'sales': ('sales.create_order', 'sales.create_quotation'),
    'invoices': ('sales.manage_invoices',),
    'returns': ('returns.create', 'returns.process'),
    'expenses': ('finance.manage_expenses', 'finance.approve_expenses'),
    'deliveries': ('logistics.update_delivery', 'logistics.assign_driver', 'fulfilment.dispatch_orders'),
    'bank_statements': ('finance.reconcile', 'finance.manage_bank_accounts'),
    'reports': ('analytics.export_reports',),
    'business_docs': ('business.update', 'settings.update'),
}

CATEGORY_READ_PERMISSIONS: dict[str, tuple[str, ...]] = {
    'products': ('products.view',),
    'brands': ('products.view',),
    'employees': (),
    'customers': ('customers.view',),
    'suppliers': ('suppliers.view',),
    'purchases': ('purchases.view',),
    'sales': ('sales.view',),
    'invoices': ('sales.view', 'finance.view_subledgers'),
    'returns': ('returns.view',),
    'expenses': ('finance.view_expenses', 'finance.view'),
    'deliveries': ('logistics.view', 'fulfilment.view'),
    'bank_statements': ('finance.reconcile', 'finance.view'),
    'reports': ('analytics.export_reports', 'finance.view_reports'),
    'business_docs': ('business.view', 'settings.view'),
}


def get_or_create_platform_settings() -> PlatformSetting:
    obj, _ = PlatformSetting.objects.get_or_create(key='global')
    return obj


@transaction.atomic
def next_document_number(tenant, prefix: str, doc_date: date | str | None = None, width: int = 4) -> str:
    if isinstance(doc_date, str) and len(doc_date) >= 4 and doc_date[:4].isdigit():
        year_str = doc_date[:4]
    elif hasattr(doc_date, 'year'):
        year_str = str(doc_date.year)
    else:
        year_str = str(timezone.localdate().year)

    seq = (
        DocumentSequence.objects.select_for_update()
        .filter(tenant=tenant, prefix=prefix, fiscal_year=year_str)
        .first()
    )
    if seq is None:
        try:
            seq = DocumentSequence.objects.create(
                tenant=tenant,
                prefix=prefix,
                fiscal_year=year_str,
                last_number=0,
            )
        except IntegrityError:
            seq = DocumentSequence.objects.select_for_update().get(
                tenant=tenant,
                prefix=prefix,
                fiscal_year=year_str,
            )

    seq.last_number += 1
    seq.save(update_fields=['last_number', 'updated_at'])
    return f'{prefix}-{year_str}-{seq.last_number:0{width}d}'


def extract_idempotency_key(request, data: dict | None = None) -> str:
    header_val = request.headers.get('Idempotency-Key') or ''
    body_val = (data or {}).get('idempotency_key') or (data or {}).get('idempotencyKey') or ''
    return str(header_val or body_val).strip()[:128]


def check_or_store_idempotency(
    *,
    tenant_id,
    endpoint: str,
    key: str,
    fn: Callable[[], tuple[int, dict]],
) -> tuple[int, dict]:
    if not key:
        return fn()

    with transaction.atomic():
        existing = (
            IdempotencyRecord.objects.select_for_update()
            .filter(tenant_id=tenant_id, endpoint=endpoint, key=key)
            .first()
        )
        if existing is not None:
            return existing.response_status, existing.response_body

        status_code, body = fn()
        normalized_body = json.loads(json.dumps(body, cls=DjangoJSONEncoder))
        IdempotencyRecord.objects.create(
            tenant_id=tenant_id,
            endpoint=endpoint,
            key=key,
            response_status=status_code,
            response_body=normalized_body,
        )
        return status_code, normalized_body


def assert_file_permission(*, membership, tenant_permissions: set[str], category: str, write: bool) -> None:
    if membership.is_owner:
        return
    mapping = CATEGORY_WRITE_PERMISSIONS if write else CATEGORY_READ_PERMISSIONS
    required = mapping.get(category, ('business.update',))
    if not required:
        return
    if not any(code in tenant_permissions for code in required):
        raise AppBaseException(
            f'Missing permission for file operation in category "{category}".',
            code='PERMISSION_DENIED',
            status_code=403,
        )


def resolve_accessible_file_url(stored_file: StoredFile, storage: SupabaseStorageService | None = None) -> str:
    svc = storage or SupabaseStorageService()
    if stored_file.visibility == StoredFile.Visibility.PUBLIC:
        return svc.get_public_url(bucket=stored_file.storage_bucket, path=stored_file.storage_path)
    return svc.create_signed_download_url(
        tenant_id=str(stored_file.tenant_id),
        bucket=stored_file.storage_bucket,
        path=stored_file.storage_path,
        download_filename=stored_file.original_filename,
    )


@transaction.atomic
def upload_tenant_file_record(
    *,
    tenant,
    user,
    category: str,
    file_obj,
    visibility: StorageVisibility | None = None,
    associated_model: str = '',
    associated_object_id: str = '',
    storage: SupabaseStorageService | None = None,
) -> tuple[StoredFile, str]:
    svc = storage or SupabaseStorageService()
    meta = svc.upload_file(
        tenant_id=str(tenant.id),
        category=category,
        filename=file_obj.name,
        file_obj=file_obj,
        content_type=getattr(file_obj, 'content_type', '') or 'application/octet-stream',
        uploaded_by_id=str(user.id),
        associated_model=associated_model,
        associated_object_id=associated_object_id,
        visibility=visibility,
    )
    stored = StoredFile.objects.create(
        id=meta.id,
        tenant=tenant,
        uploaded_by=user,
        original_filename=meta.original_filename,
        stored_filename=meta.stored_filename,
        storage_bucket=meta.storage_bucket,
        storage_path=meta.storage_path,
        content_type=meta.content_type,
        file_size=meta.file_size,
        checksum_sha256=meta.checksum_sha256,
        category=meta.category,
        visibility=meta.visibility,
        upload_status=StoredFile.UploadStatus.VERIFIED,
        associated_model=meta.associated_model,
        associated_object_id=meta.associated_object_id,
    )
    access_url = resolve_accessible_file_url(stored, svc)
    return stored, access_url


@transaction.atomic
def create_signed_upload_record(
    *,
    tenant,
    user,
    category: str,
    filename: str,
    content_type: str,
    file_size: int,
    visibility: StorageVisibility | None = None,
    associated_model: str = '',
    associated_object_id: str = '',
    storage: SupabaseStorageService | None = None,
) -> tuple[StoredFile, SignedUploadAuthorization]:
    svc = storage or SupabaseStorageService()
    auth_upload = svc.create_signed_upload_url(
        tenant_id=str(tenant.id),
        category=category,
        filename=filename,
        content_type=content_type,
        file_size=file_size,
        uploaded_by_id=str(user.id),
        associated_model=associated_model,
        associated_object_id=associated_object_id,
        visibility=visibility,
    )
    meta = auth_upload.metadata
    stored = StoredFile.objects.create(
        id=meta.id,
        tenant=tenant,
        uploaded_by=user,
        original_filename=meta.original_filename,
        stored_filename=meta.stored_filename,
        storage_bucket=meta.storage_bucket,
        storage_path=meta.storage_path,
        content_type=meta.content_type,
        file_size=meta.file_size,
        category=meta.category,
        visibility=meta.visibility,
        upload_status=StoredFile.UploadStatus.PENDING_UPLOAD,
        associated_model=meta.associated_model,
        associated_object_id=meta.associated_object_id,
    )
    return stored, auth_upload
