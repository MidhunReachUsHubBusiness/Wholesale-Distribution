from django.contrib import admin

from .models import DocumentSequence, IdempotencyRecord, PlatformSetting, StoredFile


@admin.register(StoredFile)
class StoredFileAdmin(admin.ModelAdmin):
    list_display = (
        'original_filename',
        'tenant',
        'category',
        'visibility',
        'upload_status',
        'file_size',
        'created_at',
    )
    list_filter = ('category', 'visibility', 'upload_status', 'storage_bucket')
    search_fields = ('original_filename', 'storage_path', 'tenant__name', 'uploaded_by__email')
    readonly_fields = ('id', 'checksum_sha256', 'created_at', 'updated_at')


@admin.register(PlatformSetting)
class PlatformSettingAdmin(admin.ModelAdmin):
    list_display = (
        'platform_name',
        'support_email',
        'default_trial_days',
        'allow_self_registration',
        'maintenance_mode',
    )


@admin.register(DocumentSequence)
class DocumentSequenceAdmin(admin.ModelAdmin):
    list_display = ('tenant', 'prefix', 'fiscal_year', 'last_number')
    list_filter = ('prefix', 'fiscal_year')


@admin.register(IdempotencyRecord)
class IdempotencyRecordAdmin(admin.ModelAdmin):
    list_display = ('tenant_id', 'endpoint', 'key', 'response_status', 'created_at')
    search_fields = ('endpoint', 'key')
