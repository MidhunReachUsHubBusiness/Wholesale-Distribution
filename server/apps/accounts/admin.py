from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import EmailVerificationCode, PasswordResetToken, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ('-created_at',)
    list_display = (
        'email',
        'first_name',
        'last_name',
        'email_verified',
        'is_platform_admin',
        'status',
        'is_active',
        'created_at',
    )
    list_filter = ('email_verified', 'is_platform_admin', 'status', 'is_active', 'is_staff')
    search_fields = ('email', 'first_name', 'last_name', 'phone')
    readonly_fields = ('id', 'created_at', 'updated_at', 'last_login', 'last_login_at', 'password_changed_at')

    fieldsets = (
        (None, {'fields': ('id', 'email', 'password')}),
        ('Profile', {'fields': ('first_name', 'last_name', 'phone', 'avatar_file_id', 'avatar_url')}),
        (
            'Security & Platform Role',
            {
                'fields': (
                    'email_verified',
                    'is_platform_admin',
                    'status',
                    'is_active',
                    'is_staff',
                    'is_superuser',
                    'groups',
                    'user_permissions',
                )
            },
        ),
        ('Audit Dates', {'fields': ('last_login', 'last_login_at', 'password_changed_at', 'created_at', 'updated_at')}),
    )

    add_fieldsets = (
        (
            None,
            {
                'classes': ('wide',),
                'fields': (
                    'email',
                    'first_name',
                    'last_name',
                    'phone',
                    'password1',
                    'password2',
                    'email_verified',
                    'is_platform_admin',
                ),
            },
        ),
    )


@admin.register(EmailVerificationCode)
class EmailVerificationCodeAdmin(admin.ModelAdmin):
    list_display = ('user', 'expires_at', 'used_at', 'attempts', 'created_at')
    search_fields = ('user__email',)
    readonly_fields = ('code_hash', 'created_at', 'updated_at')


@admin.register(PasswordResetToken)
class PasswordResetTokenAdmin(admin.ModelAdmin):
    list_display = ('user', 'expires_at', 'used_at', 'created_at')
    search_fields = ('user__email',)
    readonly_fields = ('token_hash', 'created_at', 'updated_at')
