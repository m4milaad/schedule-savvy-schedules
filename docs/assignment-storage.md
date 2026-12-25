# Acadex assignment storage

Run `python scripts/migration/setup_acadex.py` to add missing local secrets before upgrading, then `docker compose up -d --build --wait`. Retain the original upload and database backup keys securely. Never commit local environment files. Allow time for the first migration. Back up PostgreSQL first and stop writes during a live upgrade.

The main stack runs single-node SeaweedFS with a persistent assignment_objects volume. No S3 or admin port is published. Only the gateway on the internal objects network accepts signed object requests. S3 traffic uses HTTP on that private Docker bridge. File bytes are encrypted by Django using AES-GCM before transfer. Use private TLS transport before splitting across hosts. The archive account can read ciphertext but lacks the application encryption key. Keep Docker administrator access restricted.

Assignment handouts and submissions use the existing authenticated Django URLs. PostgreSQL holds the owner, filename and access relationships. A null content column identifies an immutable external object keyed by the upload UUID. Other uploads retain database storage. Migration authenticates the old data, writes and compares the encrypted bytes before clearing that column. It can resume after interruption. Run a full authenticated read check with `docker compose run --rm --no-deps -T migrate python manage.py move_assignment_files --verify`.

## Recovery

The database backup publishes a verified daily dump. The object-backup job then saves missing immutable ciphertext under snapshots/objects and publishes a matching dump.gpg.json manifest. Copy the dump, manifest and every referenced encrypted file to protected off-host storage. Keep the keys separately. The local volume shares the host failure domain. Monitor disk space and backup freshness. No automatic deletion of orphaned objects or old archives is configured. A failed database commit after a successful object PUT can leave an unreferenced encrypted object.

For recovery in an isolated environment, restore the database dump and original upload key first. With writes stopped and the target storage gateway ready, mount the matching snapshot volume read-only. Replace the date and volume name as appropriate.

```sh
docker compose run --rm --no-deps -T --user 0:0 -v acadex_snapshots:/snapshots:ro migrate python manage.py move_assignment_files --restore /snapshots/objects/acadex-YYYY-MM-DD.dump.gpg.json
docker compose run --rm --no-deps -T migrate python manage.py move_assignment_files --verify
```

Recovery checks SHA-256 and authenticated decryption, refuses conflicting objects and compares the stored bytes. For a pre-upgrade dump, run normal migrations first. Do not remove or prune the data volumes.

## Reproduce the mixed benchmark

Use only the disposable acadexload campus described in scripts/load/README.md. Generate separate credentials with `python scripts/load/setup.py`, prepare the 40,000 synthetic accounts, generate the scan fixtures and start eight clients. Run `python scripts/load/pdfcontroller.py --pilot --mixed` then `python scripts/load/pdfcontroller.py --mixed --keep-awake` on Windows. Reserve at least 240 GiB of host and Docker disk space. The load stack excludes object backups to avoid duplicating test data.

Each cohort uses session cookies and CSRF checks. Login runs in Django's integration client. Eight Docker clients post through NGINX, fetch each result and compare all bytes. The final database check counts owners, distinct files, submissions, students and departments. The five sizes are 1, 5, 10, 15 and 20 MiB in proportions 60%, 20%, 10%, 5% and 5%. The images are synthetic rasterized coursework with one page per MiB. Both network directions run on the same machine. Use `python scripts/load/scan_dashboard.py docs/performance/seaweed-<timestamp>.json` to publish a completed measurement.

## Offline copy to an approved independent volume

Daily snapshots now recheck ciphertext checksums, copy missing files and repair damaged files only if the source agrees with the saved checksum. They fail on a disagreement. This is local recovery, not multi-host availability.

After an administrator provisions a separate protected volume, mount it at /export. Confirm it is actually backed by independent storage. Use a new or previously matching destination. Do not create another ordinary Docker volume on the same host and assume it provides disaster recovery. The following example assumes the main project name acadex, the default local image names and an already verified external volume called approved_export. Replace the date with the matching dump date.

```sh
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --user 0:0 -v acadex_snapshots:/snapshots:ro -v approved_export:/export acadex-object-backup python -m campus.export_snapshot YYYY-MM-DD
```

The exporter copies the encrypted dump and every referenced encrypted object, verifies each copied checksum and writes the manifest last. No backend settings, decryption keys or network credentials are passed to the export container. Never treat an incomplete export as recoverable. Keep the original upload and backup keys separately. Test restore with the verified manifest in an isolated project before relying on an external copy.
