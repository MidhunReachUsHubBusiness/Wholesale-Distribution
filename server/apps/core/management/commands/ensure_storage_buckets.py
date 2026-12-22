from django.conf import settings
from django.core.management.base import BaseCommand
from supabase import create_client


class Command(BaseCommand):
    help = 'Idempotently ensure business-private and business-public buckets exist in Supabase Storage.'

    def handle(self, *args, **options):
        url = str(getattr(settings, 'SUPABASE_URL', '') or '').strip()
        key = str(getattr(settings, 'SUPABASE_SERVICE_ROLE_KEY', '') or '').strip()
        if not url or not key:
            self.stderr.write(self.style.ERROR('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.'))
            return

        client = create_client(url, key)
        existing = {getattr(b, 'name', '') for b in client.storage.list_buckets()}
        private_bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET_PRIVATE', 'business-private')
        public_bucket = getattr(settings, 'SUPABASE_STORAGE_BUCKET_PUBLIC', 'business-public')

        for name, is_public in ((private_bucket, False), (public_bucket, True)):
            if name in existing:
                self.stdout.write(f'Bucket already exists: {name} (public={is_public})')
            else:
                client.storage.create_bucket(name, options={'public': is_public})
                self.stdout.write(self.style.SUCCESS(f'Created bucket: {name} (public={is_public})'))
