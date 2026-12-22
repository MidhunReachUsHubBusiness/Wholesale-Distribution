"""
Normalized DRF exception handler producing payloads compatible with frontend httpClient:
{
  "code": "...",
  "message": "...",
  "fieldErrors": { "<field>": "..." }
}
"""

from typing import Any

from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import exception_handler


def _flatten_field_errors(detail: Any, prefix: str = '') -> dict[str, str]:
    errors: dict[str, str] = {}
    if isinstance(detail, dict):
        for key, value in detail.items():
            full_key = f'{prefix}.{key}' if prefix else str(key)
            errors.update(_flatten_field_errors(value, full_key))
    elif isinstance(detail, list):
        messages = [str(item) for item in detail if not isinstance(item, (dict, list))]
        if messages and prefix:
            errors[prefix] = messages[0]
        else:
            for idx, item in enumerate(detail):
                if isinstance(item, (dict, list)):
                    errors.update(_flatten_field_errors(item, f'{prefix}[{idx}]'))
    elif prefix:
        errors[prefix] = str(detail)
    return errors


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    response = exception_handler(exc, context)
    if response is None:
        return None

    code = f'HTTP_{response.status_code}'
    if hasattr(exc, 'error_code'):
        code = str(exc.error_code).upper()
    elif isinstance(exc, APIException):
        raw_codes = exc.get_codes()
        code = str(raw_codes if isinstance(raw_codes, str) else exc.default_code).upper()

    data = response.data
    field_errors: dict[str, str] | None = None
    message = 'Request could not be processed.'

    if isinstance(data, dict):
        if 'detail' in data:
            message = str(data['detail'])
        elif 'non_field_errors' in data:
            nfe = data['non_field_errors']
            message = str(nfe[0]) if isinstance(nfe, list) and nfe else str(nfe)
        else:
            extracted = _flatten_field_errors(data)
            if extracted:
                field_errors = extracted
                first_msg = next(iter(extracted.values()))
                message = first_msg if response.status_code == status.HTTP_400_BAD_REQUEST else message
    elif isinstance(data, list) and data:
        message = str(data[0])

    payload: dict[str, Any] = {
        'code': code,
        'message': message,
    }
    explicit_field_errors = getattr(exc, 'field_errors', None)
    if explicit_field_errors:
        field_errors = {**(field_errors or {}), **explicit_field_errors}
    if field_errors:
        payload['fieldErrors'] = field_errors

    response.data = payload
    return response
