"""
Domain and infrastructure exception classes mapped cleanly to HTTP error responses.
"""

from rest_framework import status
from rest_framework.exceptions import APIException


class AppBaseException(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = 'APPLICATION_ERROR'
    default_detail = 'The request could not be completed.'

    def __init__(
        self,
        detail: str | None = None,
        code: str | None = None,
        status_code: int | None = None,
        field_errors: dict[str, str] | None = None,
    ) -> None:
        if status_code is not None:
            self.status_code = status_code
        super().__init__(detail=detail or self.default_detail, code=code or self.default_code)
        self.error_code = code or self.default_code
        self.field_errors = field_errors


class TenantIsolationError(AppBaseException):
    status_code = status.HTTP_403_FORBIDDEN
    default_code = 'TENANT_ACCESS_DENIED'
    default_detail = 'Authenticated user lacks active membership or permission in this tenant.'


class StorageConfigError(AppBaseException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = 'STORAGE_NOT_CONFIGURED'
    default_detail = 'Supabase Storage credentials are not configured.'


class StorageValidationError(AppBaseException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = 'INVALID_FILE_UPLOAD'
    default_detail = 'Uploaded file failed type, extension, or size validation.'


class StoragePermissionError(AppBaseException):
    status_code = status.HTTP_403_FORBIDDEN
    default_code = 'STORAGE_ACCESS_DENIED'
    default_detail = 'You do not have permission to access this storage object.'


class StorageSecurityError(AppBaseException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = 'STORAGE_SECURITY_VIOLATION'
    default_detail = 'Unsafe storage operation blocked by server policy.'


class StorageOperationError(AppBaseException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_code = 'STORAGE_PROVIDER_ERROR'
    default_detail = 'Supabase Storage operation failed.'


class EmailDeliveryError(AppBaseException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = 'EMAIL_DELIVERY_FAILED'
    default_detail = (
        'We could not deliver the verification email right now. '
        'Please try again in a few moments.'
    )
