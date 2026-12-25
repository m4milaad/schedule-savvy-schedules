"""Rebuild the synthetic stack's public pgvector index from the private FastAPI service."""
from hashlib import sha256
import json
import os
from time import sleep
from urllib.request import urlopen

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from campus.models import RagDocument


class Command(BaseCommand):
    def handle(self, *args, **kwargs):
        if settings.ENVIRONMENT != "development" or os.getenv("CAMPUS_LOCAL") != "1":
            raise CommandError("Only available in the local campus stack")
        for retry in range(30):
            try:
                with urlopen("http://ai:8001/documents", timeout=10) as response:
                    items = json.load(response)
                break
            except OSError:
                if retry == 29:
                    raise CommandError("Unable to reach the local document service") from None
                sleep(2)
        records = {}
        for n, item in enumerate(items):
            digest = sha256(item["text"].encode()).hexdigest()
            records[digest] = RagDocument(id="campus-public-" + digest, content_hash=digest,
                page_title=item["page_title"], source_url=item.get("source_url", ""),
                date_scraped=timezone.now(), chunk_index=n, content=item["text"],
                embedding=json.dumps(item["embedding"], allow_nan=False))
        if not records:
            raise CommandError("Empty document index")
        with transaction.atomic():
            RagDocument.objects.filter(pk__startswith="campus-public-").delete()
            RagDocument.objects.bulk_create(records.values())
        self.stdout.write(f"Indexed {len(records)} public passages in local PostgreSQL.")
