"""
Base Django settings for the Wholesale & Distribution SaaS backend.

Cloud Architecture:
- Relational DB: Supabase PostgreSQL via Django's PostgreSQL backend (SSL required, no SQLite fallback).
- File Storage: Supabase Storage exclusively (no FileSystemStorage or local MEDIA_ROOT).
- Secrets & Env: python-decouple reading server/.env or process environment.
"""

from datetime import timedelta
from pathlib import Path

from corsheaders.defaults import default_headers
from decouple import Config, Csv, RepositoryEnv

from shared.utilities.db import build_supabase_postgres_config
from shared.utilities.email import build_email_settings

# server/
BASE_DIR = Path(__file__).resolve().parent.parent.parent

_ENV_FILE = BASE_DIR / '.env'
config = Config(RepositoryEnv(str(_ENV_FILE))) if _ENV_FILE.exists() else __import__('decouple').config

DJANGO_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
]

THIRD_PARTY_APPS = [
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'django_filters',
    'drf_spectacular',
]

# Register core, custom user (`accounts`), multi-tenancy (`tenancy`), and RBAC apps
# BEFORE creating/applying initial migrations.
LOCAL_APPS = [
    'apps.core',
    'apps.accounts',
    'apps.tenancy',
    'apps.rbac',
    'apps.notifications',
    'apps.audit',
    'apps.subscriptions',
    'apps.warehouses',
    'apps.suppliers',
    'apps.catalog',
    'apps.customers',
    'apps.inventory',
    'apps.purchasing',
    'apps.sales',
    'apps.returns',
    'apps.finance',
    'apps.logistics',
    'apps.communications',
    'apps.automation',
    'apps.analytics',
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

# Supabase PostgreSQL (No SQLite fallback; single non-conflicting config builder)
DATABASES = {
    'default': build_supabase_postgres_config(config),
}

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Custom email-first user model established before first migration
AUTH_USER_MODEL = 'accounts.User'
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
        'OPTIONS': {'min_length': 8},
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization & Timezone
LANGUAGE_CODE = 'en-us'
TIME_ZONE = config('DJANGO_TIME_ZONE', default='UTC')
USE_I18N = True
USE_TZ = True

# Static files metadata only (collectstatic output for app server/CDN, never business uploads)
STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Centralized Supabase Storage exclusively (Local FileSystemStorage / MEDIA_ROOT prohibited)
STORAGES = {
    'default': {
        'BACKEND': 'shared.storage.django_backend.SupabaseDjangoStorage',
    },
    'staticfiles': {
        'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage',
    },
}

SUPABASE_URL = (
    str(config('SUPABASE_URL', default='') or '').strip()
    or str(config('SUPABASE_PROJECT_URL', default='') or '').strip()
)
SUPABASE_SERVICE_ROLE_KEY = (
    str(config('SUPABASE_SERVICE_ROLE_KEY', default='') or '').strip()
    or str(config('SUPABASE_SECRET_KEY', default='') or '').strip()
)
SUPABASE_STORAGE_BUCKET_PRIVATE = str(
    config('SUPABASE_STORAGE_BUCKET_PRIVATE', default='business-private') or 'business-private'
).strip()
SUPABASE_STORAGE_BUCKET_PUBLIC = str(
    config('SUPABASE_STORAGE_BUCKET_PUBLIC', default='business-public') or 'business-public'
).strip()
SUPABASE_SIGNED_URL_EXPIRES_SECONDS = config(
    'SUPABASE_SIGNED_URL_EXPIRES_SECONDS',
    default=300,
    cast=int,
)

# Django REST Framework
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'apps.accounts.authentication.CookieOrHeaderJWTAuthentication',
    ),
    'DEFAULT_RENDERER_CLASSES': (
        'djangorestframework_camel_case.render.CamelCaseJSONRenderer',
        'djangorestframework_camel_case.render.CamelCaseBrowsableAPIRenderer',
    ),
    'DEFAULT_PARSER_CLASSES': (
        'djangorestframework_camel_case.parser.CamelCaseJSONParser',
        'djangorestframework_camel_case.parser.CamelCaseMultiPartParser',
        'djangorestframework_camel_case.parser.CamelCaseFormParser',
    ),
    'JSON_UNDERSCOREIZE': {
        'no_underscore_before_number': True,
    },
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_FILTER_BACKENDS': (
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ),
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'DEFAULT_PAGINATION_CLASS': 'shared.utilities.pagination.StandardResultsSetPagination',
    'PAGE_SIZE': 25,
    'DEFAULT_THROTTLE_RATES': {
        'auth_resend_verification': config('AUTH_RESEND_VERIFICATION_THROTTLE_RATE', default='20/hour'),
        'tenant_invitation_resend': config('TENANT_INVITATION_RESEND_THROTTLE_RATE', default='30/hour'),
    },
    'EXCEPTION_HANDLER': 'shared.exceptions.custom_exception_handler',
    'COERCE_DECIMAL_TO_STRING': True,
    'DATETIME_FORMAT': 'iso-8601',
}

JWT_AUTH_ACCESS_COOKIE = 'vantix_access'
JWT_AUTH_REFRESH_COOKIE = 'vantix_refresh'
JWT_AUTH_COOKIE_SAMESITE = 'Lax'

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(
        minutes=config('JWT_ACCESS_TOKEN_LIFETIME_MINUTES', default=15, cast=int),
    ),
    'REFRESH_TOKEN_LIFETIME': timedelta(
        days=config('JWT_REFRESH_TOKEN_LIFETIME_DAYS', default=7, cast=int),
    ),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'UPDATE_LAST_LOGIN': True,
    'ALGORITHM': 'HS256',
    'AUTH_HEADER_TYPES': ('Bearer',),
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'Vantix Wholesale & Distribution SaaS API',
    'DESCRIPTION': 'Multi-tenant Wholesale & Distribution Business Automation backend API.',
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
    'COMPONENT_SPLIT_REQUEST': True,
    'POSTPROCESSING_HOOKS': [
        'drf_spectacular.hooks.postprocess_schema_enums',
        'drf_spectacular.contrib.djangorestframework_camel_case.camelize_serializer_fields',
    ],
    'ENUM_NAME_OVERRIDES': {
        'UserStatusEnum': 'apps.accounts.models.User.Status',
        'TenantStatusEnum': 'apps.tenancy.models.Tenant.Status',
        'ActiveInactiveStatusEnum': [('active', 'Active'), ('inactive', 'Inactive')],
        'InvitationStatusEnum': 'apps.tenancy.models.BusinessInvitation.Status',
        'NotificationCategoryEnum': 'apps.notifications.models.Notification.Category',
        'IntegrationCategoryEnum': 'apps.subscriptions.models.PlatformIntegration.Category',
        'StorageCategoryEnum': [
            (key, key)
            for key in (
                'bank_statements',
                'brands',
                'business_docs',
                'customers',
                'deliveries',
                'employees',
                'expenses',
                'invoices',
                'products',
                'purchases',
                'reports',
                'returns',
                'sales',
                'suppliers',
            )
        ],
        'AuditLogStatusEnum': 'apps.audit.models.PlatformAuditLog.Status',
        'IntegrationStatusEnum': 'apps.subscriptions.models.PlatformIntegration.Status',
        'FileUploadStatusEnum': 'shared.storage.metadata.AbstractStoredFileMetadata.UploadStatus',
        'ProductStatusEnum': 'apps.catalog.models.Product.Status',
        'StockTransferStatusEnum': 'apps.inventory.models.StockTransfer.Status',
        'LowStockRequisitionStatusEnum': 'apps.inventory.models.LowStockRequisitionRecord.Status',
        'BranchTypeEnum': 'apps.tenancy.models.Branch.BranchType',
        'WarehouseTypeEnum': 'apps.warehouses.models.Warehouse.WarehouseType',
        'PurchaseRequisitionStatusEnum': 'apps.purchasing.models.PurchaseRequisition.Status',
        'SupplierQuotationStatusEnum': 'apps.purchasing.models.SupplierQuotation.Status',
        'PurchaseOrderStatusEnum': 'apps.purchasing.models.PurchaseOrder.Status',
        'GrnStatusEnum': 'apps.purchasing.models.GoodsReceiptNote.Status',
        'PurchaseBillStatusEnum': 'apps.purchasing.models.PurchaseBill.Status',
        'SalesQuotationStatusEnum': 'apps.sales.models.SalesQuotation.Status',
        'SalesOrderStatusEnum': 'apps.sales.models.SalesOrder.Status',
        'PickingListStatusEnum': 'apps.sales.models.PickingList.Status',
        'PackingRecordStatusEnum': 'apps.sales.models.PackingRecord.Status',
        'DispatchRecordStatusEnum': 'apps.sales.models.DispatchRecord.Status',
        'SalesInvoiceStatusEnum': 'apps.sales.models.SalesInvoice.Status',
        'SalesReturnStatusEnum': 'apps.returns.models.SalesReturn.Status',
        'PurchaseReturnStatusEnum': 'apps.returns.models.PurchaseReturn.Status',
        'ReplacementOrderStatusEnum': 'apps.returns.models.ReplacementOrder.Status',
        'CreditDebitNoteStatusEnum': 'apps.returns.models.CreditNote.Status',
        'FiscalPeriodStatusEnum': 'apps.finance.models.FiscalPeriod.Status',
        'JournalStatusEnum': 'apps.finance.models.JournalEntry.Status',
        'JournalEntryKindEnum': 'apps.finance.models.JournalEntry.EntryKind',
        'CashBankAccountKindEnum': 'apps.finance.models.CashBankAccount.AccountKind',
        'BankStatementDirectionEnum': 'apps.finance.models.BankStatementLine.Direction',
        'BankStatementStatusEnum': 'apps.finance.models.BankStatementLine.Status',
        'ExpenseVoucherStatusEnum': 'apps.finance.models.ExpenseVoucher.Status',
        'ExpenseSettlementModeEnum': 'apps.finance.models.ExpenseVoucher.SettlementMode',
        'DeliveryRouteStatusEnum': 'apps.logistics.models.DeliveryRoute.Status',
        'DeliveryTaskStatusEnum': 'apps.logistics.models.DeliveryTask.Status',
        'CommunicationChannelEnum': 'apps.communications.models.CommunicationChannelConfig.Channel',
        'RecipientTypeEnum': 'apps.communications.models.RecipientConsent.RecipientType',
        'CommunicationDeliveryStatusEnum': 'apps.communications.models.CommunicationLog.DeliveryStatus',
        'FollowUpTaskStatusEnum': 'apps.communications.models.CustomerFollowUpTask.Status',
        'AutomationTriggerModeEnum': 'apps.automation.models.AutomationRule.TriggerMode',
        'AutomationActionTypeEnum': 'apps.automation.models.AutomationRule.ActionType',
        'AutomationExecutionStatusEnum': 'apps.automation.models.AutomationExecution.Status',
        'CustomReportFormatEnum': 'apps.analytics.models.CustomReportExport.Format',
        'CustomReportExportStatusEnum': 'apps.analytics.models.CustomReportExport.Status',
        'ScheduledReportFrequencyEnum': 'apps.analytics.models.ScheduledReportDefinition.Frequency',
    },
}

# CORS & CSRF headers matching React frontend Axios client (X-Tenant-ID, X-CSRFToken, Idempotency-Key)
CORS_ALLOWED_ORIGINS = config(
    'CORS_ALLOWED_ORIGINS',
    default='http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174',
    cast=Csv(),
)
CSRF_TRUSTED_ORIGINS = config(
    'CSRF_TRUSTED_ORIGINS',
    default='http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174',
    cast=Csv(),
)
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = [
    *default_headers,
    'x-tenant-id',
    'idempotency-key',
]

# Redis & Celery Broker
REDIS_URL = config('REDIS_URL', default='redis://localhost:6379/0')
CELERY_BROKER_URL = config('CELERY_BROKER_URL', default=REDIS_URL)
CELERY_RESULT_BACKEND = config('CELERY_RESULT_BACKEND', default=REDIS_URL)
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = TIME_ZONE
CELERY_TASK_TRACK_STARTED = True
CELERY_BEAT_SCHEDULE = {
    'automation-scheduled-rules-hourly': {
        'task': 'apps.automation.run_scheduled_automations_periodic',
        'schedule': 3600.0,
    },
    'analytics-scheduled-reports-daily': {
        'task': 'apps.analytics.run_scheduled_reports_periodic',
        'schedule': 86400.0,
    },
}

_EMAIL_CFG = build_email_settings(config, production=False)
EMAIL_BACKEND = _EMAIL_CFG['EMAIL_BACKEND']
EMAIL_HOST = _EMAIL_CFG['EMAIL_HOST']
EMAIL_PORT = _EMAIL_CFG['EMAIL_PORT']
EMAIL_HOST_USER = _EMAIL_CFG['EMAIL_HOST_USER']
EMAIL_HOST_PASSWORD = _EMAIL_CFG['EMAIL_HOST_PASSWORD']
EMAIL_USE_TLS = _EMAIL_CFG['EMAIL_USE_TLS']
EMAIL_USE_SSL = _EMAIL_CFG['EMAIL_USE_SSL']
EMAIL_TIMEOUT = _EMAIL_CFG['EMAIL_TIMEOUT']
DEFAULT_FROM_NAME = _EMAIL_CFG['DEFAULT_FROM_NAME']
DEFAULT_FROM_EMAIL = _EMAIL_CFG['DEFAULT_FROM_EMAIL']
SERVER_EMAIL = _EMAIL_CFG['SERVER_EMAIL']

EMAIL_VERIFICATION_CODE_TTL_MINUTES = max(
    1,
    config('EMAIL_VERIFICATION_CODE_TTL_MINUTES', default=15, cast=int),
)
EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = max(
    0,
    config('EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS', default=60, cast=int),
)
EMAIL_VERIFICATION_MAX_RESENDS_PER_HOUR = max(
    1,
    config('EMAIL_VERIFICATION_MAX_RESENDS_PER_HOUR', default=5, cast=int),
)
EMAIL_VERIFICATION_MAX_ATTEMPTS = max(
    1,
    config('EMAIL_VERIFICATION_MAX_ATTEMPTS', default=5, cast=int),
)
FRONTEND_BASE_URL = str(config('FRONTEND_BASE_URL', default='') or '').strip().rstrip('/')
INVITATION_EXPIRY_DAYS = max(1, config('INVITATION_EXPIRY_DAYS', default=7, cast=int))
INVITATION_RESEND_COOLDOWN_SECONDS = max(
    0,
    config('INVITATION_RESEND_COOLDOWN_SECONDS', default=30, cast=int),
)

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'standard': {
            'format': '[{asctime}] {levelname} {name}: {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'standard',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': config('DJANGO_LOG_LEVEL', default='INFO'),
    },
}
