"""
Ensure the Celery app loads cleanly when Django initializes.
"""

from .celery import app as celery_app

__all__ = ('celery_app',)
