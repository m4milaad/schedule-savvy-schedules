"""Incremental encrypted object snapshots. The archive account has no decryption key."""
import hashlib
import json
import os
from pathlib import Path
import time

import psycopg
from .object_store import client, download

ROOT = Path("/snapshots/objects")


def publish(path, data):
    temp = path.with_suffix(".part")
    temp.write_bytes(data)
    temp.replace(path)


def verify_or_copy(conn, pk, target, checksum):
    """Keep intact snapshots. Only repair with bytes matching the stored digest."""
    expected = checksum.read_text() if checksum.exists() else None
    if target.exists() and expected:
        with target.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() == expected:
                return expected
    data = download(conn, pk)
    actual = hashlib.sha256(data).hexdigest()
    if expected is not None and actual != expected:
        raise ValueError("Archive and source disagree with recorded checksum")
    publish(target, data)
    with target.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != actual:
            raise OSError("Snapshot failed readback")
    publish(checksum, actual.encode())
    return actual


def prune(root):
    """Forget attachments that only expired database backups refer to."""
    kept = {dump.name + ".json" for dump in root.parent.glob("acadex-*.dump.gpg")}
    lists = [path for path in root.glob("*.json") if path.name in kept]
    if not lists:
        return
    needed = kept.union(*(json.loads(path.read_text()) for path in lists))
    for path in root.iterdir():
        if path.name not in needed and path.stem not in needed:
            path.unlink()


def snapshot(dump):
    conn = client("acadex-archive", os.environ["ARCHIVE_SECRET"])
    with psycopg.connect("") as db:
        ids = db.execute("SELECT id FROM campus_upload WHERE content IS NULL").fetchall()
    manifest = {}
    for (pk,) in ids:
        target = ROOT / pk.hex
        checksum = target.with_suffix(".sha256")
        manifest[pk.hex] = verify_or_copy(conn, pk, target, checksum)
    publish(ROOT / (dump.name + ".json"), json.dumps(manifest, sort_keys=True).encode())
    print(f"Archived {len(ids)} encrypted attachments for {dump.name}")


if __name__ == "__main__":
    os.umask(0o077)
    ROOT.mkdir(exist_ok=True)
    while True:
        dumps = sorted(ROOT.parent.glob("acadex-*.dump.gpg"))
        if dumps and not (ROOT / (dumps[-1].name + ".json")).exists():
            snapshot(dumps[-1])
            prune(ROOT)
        time.sleep(60)
