"""Offline export of an encrypted database dump and its referenced encrypted objects."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile


def digest(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def transfer(src, dst, expected):
    if dst.is_symlink() or src.is_symlink():
        raise ValueError("Unexpected link in backup")
    if dst.exists():
        if digest(dst) == expected:
            return
        raise ValueError("Conflicting destination. Preserve it and inspect before retrying.")
    temporary = tempfile.NamedTemporaryFile(dir=dst.parent, delete=False)
    part = Path(temporary.name)
    try:
        with temporary, src.open("rb") as stream:
            shutil.copyfileobj(stream, temporary)
            temporary.flush()
            os.fsync(temporary.fileno())
        if digest(part) != expected:
            raise ValueError("Backup checksum mismatch")
        part.replace(dst)
    finally:
        part.unlink(missing_ok=True)


def export(source, destination, date):
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", date):
        raise ValueError("Specify a snapshot date in YYYY-MM-DD format")
    if source.samefile(destination):
        raise ValueError("Choose a separate destination")
    filename = f"acadex-{date}.dump.gpg"
    manifest = source / "objects" / (filename + ".json")
    refs = json.loads(manifest.read_text())
    objects = destination / "objects"
    if objects.is_symlink():
        raise ValueError("Invalid destination")
    objects.mkdir(mode=0o700, exist_ok=True)
    for name, expected in refs.items():
        if not re.fullmatch("[0-9a-f]{32}", name) or not re.fullmatch("[0-9a-f]{64}", expected):
            raise ValueError("Invalid archive manifest")
        transfer(source / "objects" / name, objects / name, expected)
    transfer(source / filename, destination / filename, digest(source / filename))
    transfer(manifest, objects / manifest.name, digest(manifest))
    print(f"Verified {len(refs)} encrypted objects and the database dump for {date}")


if __name__ == "__main__":
    os.umask(0o077)
    export(Path("/snapshots"), Path("/export"), sys.argv[1])
