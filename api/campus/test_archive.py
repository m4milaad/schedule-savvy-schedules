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
