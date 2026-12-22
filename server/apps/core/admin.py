from django.contrib import admin

from .models import StoredFile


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
