import tempfile
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase
from .archive_objects import verify_or_copy


class ArchiveIntegrity(SimpleTestCase):
    @patch("campus.archive_objects.download")
    def test_repair_requires_matching_digest(self, read):
        with tempfile.TemporaryDirectory() as directory:
            pk = uuid4()
            path = Path(directory) / pk.hex
            args = (None, pk, path, path.with_suffix(".sha256"))
            read.return_value = b"ACX1" + bytes(64)
            expected = verify_or_copy(*args)
            self.assertEqual(verify_or_copy(*args), expected)
            read.assert_called_once()
            path.write_bytes(b"broken")
            self.assertEqual(verify_or_copy(*args), expected)
            self.assertEqual(path.read_bytes(), read.return_value)
            path.write_bytes(b"broken")
            read.return_value = b"ACX1" + bytes(65)
            with self.assertRaises(ValueError):
                verify_or_copy(*args)
            self.assertEqual(path.read_bytes(), b"broken")

    def test_offline_export_publishes_manifest_last_and_preserves_conflicts(self):
        import json
        from .export_snapshot import export, digest
        with tempfile.TemporaryDirectory() as src, tempfile.TemporaryDirectory() as dst:
            source, dest = Path(src), Path(dst)
            folder = source / "objects"
            folder.mkdir()
            dump = source / "acadex-2026-12-23.dump.gpg"
            dump.write_bytes(b"test-dump")
            blob = folder / uuid4().hex
            blob.write_bytes(b"test-object")
            manifest = folder / (dump.name + ".json")
            manifest.write_text(json.dumps({blob.name: digest(blob)}))
            blob.write_bytes(b"corrupt")
            with self.assertRaises(ValueError):
                export(source, dest, "2026-12-23")
            self.assertFalse((dest/"objects"/manifest.name).exists())
            blob.write_bytes(b"test-object")
            export(source, dest, "2026-12-23")
            self.assertEqual((dest/"objects"/manifest.name).read_bytes(), manifest.read_bytes())
            self.assertEqual((dest/dump.name).read_bytes(), dump.read_bytes())
            dump.write_bytes(b"different")
            with self.assertRaises(ValueError):
                export(source, dest, "2026-12-23")
            self.assertEqual((dest/dump.name).read_bytes(), b"test-dump")

    def test_old_archives_lose_only_unreferenced_files(self):
        import json
        from .archive_objects import prune
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "objects"
            root.mkdir()
            for name in ("shared", "old", "fresh"):
                (root / name).write_bytes(b"x")
                (root / name).with_suffix(".sha256").write_text("x")
            (root / "acadex-1.dump.gpg.json").write_text(json.dumps({"shared": "x", "old": "x"}))
            (root / "acadex-2.dump.gpg.json").write_text(json.dumps({"shared": "x", "fresh": "x"}))
            prune(root)  # no dump at all: a wrong mount must not empty the archive
            self.assertTrue((root / "old").exists())
            (root.parent / "acadex-2.dump.gpg").touch()
            prune(root)
            self.assertEqual({p.name for p in root.iterdir()},
                             {"shared", "shared.sha256", "fresh", "fresh.sha256", "acadex-2.dump.gpg.json"})

    def test_second_copy_is_sent_once_and_lists_go_last(self):
        from . import offsite
        with tempfile.TemporaryDirectory() as src, tempfile.TemporaryDirectory() as sent:
            source = Path(src)
            (source / "objects").mkdir()
            for name in ("acadex-1.dump.gpg", "acadex-2.dump.gpg.part", "objects/a1", "objects/acadex-1.dump.gpg.json"):
                (source / name).write_bytes(b"x")
            with patch.object(offsite, "SOURCE", source), patch.object(offsite, "SENT", Path(sent)), \
                    patch.object(offsite.http, "request") as request:
                request.return_value.status = 201
                url = "https://store.example.invalid/backups?sig=secret"
                self.assertEqual((offsite.copy_new(url), offsite.copy_new(url)), (3, 0))
                for name, code, taken in (("a", "UnauthorizedBlobOverwrite", True), ("b", "AuthenticationFailed", False)):
                    (source / f"acadex-{name}.gpg").touch()
                    request.return_value.status, request.return_value.headers = 403, {"x-ms-error-code": code}
                    if taken:
                        self.assertEqual(offsite.copy_new(url), 1)
                    else:
                        self.assertRaises(OSError, offsite.copy_new, url)
            self.assertEqual([c.args[1] for c in request.call_args_list[:3]], [
                f"https://store.example.invalid/backups/{name}?sig=secret" for name in
                ("objects/a1", "objects/acadex-1.dump.gpg.json", "acadex-1.dump.gpg")])
