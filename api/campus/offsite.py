"""Copy the encrypted backups to an Azure Blob container. This service has no key to open them."""
import os
from pathlib import Path
import time
from urllib.parse import quote, urlsplit

import urllib3

SOURCE, SENT = Path("/snapshots"), Path("/sent")
http = urllib3.PoolManager(retries=False, timeout=urllib3.Timeout(connect=10, read=600))


def upload(container, name, path):
    target = urlsplit(container)
    url = target._replace(path=target.path.rstrip("/") + "/" + quote(name)).geturl()
    # shortcut: one request per file, so a database backup may be at most 5000 MiB. Send blocks above that.
    with path.open("rb") as body:
        reply = http.request("PUT", url, body=body, headers={
            "Content-Length": str(path.stat().st_size), "x-ms-blob-type": "BlockBlob",
            "x-ms-version": "2021-12-02", "If-None-Match": "*"})
    # An earlier run may have sent it and stopped before noting that.
    already = reply.status == 409 or reply.headers.get("x-ms-error-code") == "UnauthorizedBlobOverwrite"
    if reply.status != 201 and not already:
        raise OSError(f"The storage answered {reply.status} for {name}")


def copy_new(container):
    """Attachments go first and the list that names them last, so a copied list is always complete."""
    files = sorted(SOURCE.glob("objects/*"), key=lambda p: p.suffix == ".json") + sorted(SOURCE.glob("acadex-*.gpg"))
    count = 0
    for path in files:
        name = path.relative_to(SOURCE).as_posix()
        done = SENT / name.replace("/", "_")
        if path.suffix == ".part" or done.exists():
            continue
        upload(container, name, path)
        done.touch()
        count += 1
    return count


if __name__ == "__main__":
    container = os.environ.get("OFFSITE_SAS_URL")
    if not container:
        print("OFFSITE_SAS_URL is not set. Backups exist only on this server.", flush=True)
    # The first copy gets the same 26 hours that the health check gives every later one.
    if not (SENT / "started").exists():
        (SENT / "started").touch()
    while True:
        try:
            if container and (count := copy_new(container)):
                print(f"Copied {count} files to the second location", flush=True)
        except (OSError, urllib3.exceptions.HTTPError) as error:
            # The address holds a signature, so never print the error text of a request.
            print("Copy failed:", error if type(error) is OSError else type(error).__name__, flush=True)
        time.sleep(600)
