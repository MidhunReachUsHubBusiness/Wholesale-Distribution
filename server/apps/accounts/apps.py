from django.apps import AppConfig


class AccountsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.accounts'
    verbose_name = 'User Accounts & Authentication'

    def ready(self) -> None:
        # Register OpenAPI authentication scheme with drf-spectacular cleanly.
        from . import schema  # noqa: F401
