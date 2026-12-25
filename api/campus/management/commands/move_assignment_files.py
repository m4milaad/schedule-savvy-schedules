"""Idempotent, restartable database-to-object-store migration for assignment files."""
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID
import hashlib
import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from campus.file_crypto import unseal
from campus.models import Assignment, Submission, Upload
from campus.object_store import app_client, download, store


def assignment_ids():
    prefix = "/api/v1/portal/file/"
    ids = set()
    for model in (Assignment, Submission):
        for url in model.objects.filter(file_url__startswith=prefix).values_list("file_url", flat=True).iterator():
            ids.add(UUID(url[len(prefix):].strip("/")))
    return sorted(ids)


class Command(BaseCommand):
    help = "Copy encrypted assignments, verify each byte and migrate the database pointer"

    def add_arguments(self, parser):
        group = parser.add_mutually_exclusive_group()
        group.add_argument("--verify", action="store_true")
        group.add_argument("--restore", type=Path, help="Manifest matching the restored PostgreSQL dump")

    def handle(self, **options):
        if not settings.OBJECT_SECRET or connection.settings_dict["USER"] != "acadex_m2":
            raise CommandError("Run in the isolated migration service with object storage configured.")
        conn = app_client()
        if options["restore"]:
            path = options["restore"]
            manifest = json.loads(path.read_text())
            restored = 0
            for item in Upload.objects.filter(content__isnull=True).iterator():
                name = item.pk.hex
                data = (path.parent / name).read_bytes()
                if hashlib.sha256(data).hexdigest() != manifest.get(name):
                    raise CommandError("Missing or corrupt archive entry")
                item.content = data
                unseal(item)
                store(conn, item.pk, data)
                if download(conn, item.pk) != data:
                    raise CommandError("Restored object did not match archive")
                restored += 1
            self.stdout.write(f"Restored and verified {restored} objects")
            return
        ids = assignment_ids()
        moved = checked = 0

        def transfer(item):
            if item.content is None:
                item.content = download(conn,item.pk)
                unseal(item)
                return False
            if options["verify"]:
                raise CommandError("An assignment still uses database storage.")
            unseal(item)
            raw = bytes(item.content)
            store(conn,item.pk,raw)
            if download(conn,item.pk) != raw:
                raise CommandError("Attachment verification failed")
            return True

        with ThreadPoolExecutor(max_workers=4) as threads:
            for pos in range(0,len(ids),500):
                keys = ids[pos:pos+500]
                rows = Upload.objects.filter(pk__in=keys)
                if rows.count() != len(keys):
                    raise CommandError("An assignment references missing metadata")
                if not options["verify"]:
                    rows = rows.filter(content__isnull=False)
                pending = []
                for item in rows.iterator(chunk_size=8):
                    pending.append((item.pk,threads.submit(transfer,item)))
                    if len(pending) >= 8:
                        moved += self.finish(pending)
                        checked += len(pending)
                        pending.clear()
                moved += self.finish(pending)
                checked += len(pending)
                if checked and (pos+500)%5000==0:
                    self.stdout.write(f"Checked {checked}, moved {moved}")
        self.stdout.write(f"Referenced {len(ids)}, checked {checked}, moved {moved}")

    @staticmethod
    def finish(batch):
        keys = [pk for pk,result in batch if result.result()]
        if keys:
            with transaction.atomic():
                return Upload.objects.filter(pk__in=keys,content__isnull=False).update(content=None)
        return 0