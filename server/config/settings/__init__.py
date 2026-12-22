"""
Select the active Django settings module based on DJANGO_ENV when importing
``config.settings`` directly. Explicit modules such as
``config.settings.development`` or ``config.settings.production`` can also be
targeted directly via ``DJANGO_SETTINGS_MODULE``.
"""

import os

_environment = os.getenv('DJANGO_ENV', 'development').strip().lower()

if _environment == 'production':
    from .production import *  # noqa: F401, F403
else:
    from .development import *  # noqa: F401, F403
