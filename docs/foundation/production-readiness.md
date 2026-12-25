# Acadex production readiness

See the [subsequent security verification](security-verification.md) for updated authentication, backup and regression results.

21 December 2026 • Local verification • **NO-GO for production cutover**

Keep the existing deployments unchanged. Testing used disposable or isolated development services, synthetic identities, local AI, Mailpit and an Android emulator. No production data was copied, provider messages sent, production policies changed or remote deployments triggered. This report supersedes the test counts and coverage limits in earlier local reports.

## Automated results

| Check | Observed result |
| --- | --- |
| Django and PostgreSQL 19 on x86-64 | 44/44 passed in 10.142 s |
| React | 43/43 passed in 9 files in 10.67 s with a 20 s per-test timeout |
| Migration tooling | 5/5 passed in 0.014 s |
| Emulated ARM64 API and PostgreSQL 19 with x86-64 Redis | Same 44/44 passed in 213.359 s. Excluded from the 92 distinct tests above |
| All services in the ARM64 test overlay | Blocked at startup. Both Redis instances stopped on ARM64-COW-BUG. PostgreSQL became healthy |
| Build checks | TypeScript, migration drift, OpenAPI validation and schema comparison passed. Targeted frontend lint had no errors. Earlier broader checks reported 22 warnings |
| Test harness | Node syntax and Python compilation passed. The new CI steps have only been exercised locally, with no remote workflow run |

The host was x86-64 with 20 logical CPUs and about 11.5 GiB available to Docker. The Redis safety check remained enabled. The mixed run used separate cache and broker processes. Emulation timing cannot predict native ARM64 performance.

## Performance

The expanded x86-64 run completed 8,320 requests with no failed probes. Each signed-in client issued 128 consecutive requests, split evenly among the current user, departments, examination schedule and a read-only portal query for five enrolments. Timings exclude login. The test used Python HTTP clients inside the backend container against Gunicorn on loopback with two workers and two threads per worker.

| Concurrent clients | Requests | Requests/s | p50 ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 128 | 73.7 | 13.2 | 16.6 | 17.9 |
| 16 | 2,048 | 241.5 | 62.1 | 116.9 | 133.3 |
| 48 | 6,144 | 239.9 | 198.7 | 361.3 | 393.7 |

Tripling concurrency from 16 to 48 gave essentially flat throughput and more than tripled p95. An earlier independent 16-client sample of 1,024 requests delivered 202.1 requests/s with p95 of 142.5 ms. Use these as local baselines only. The 20,000 synthetic students describe dataset size. Peak simultaneous clients numbered 48. A capacity decision still needs agreed latency and error targets, sustained peak traffic through ingress, realistic writes, imports, exam publication, background jobs and AI traffic on the intended hardware.

## Migration and rollback

The [rehearsal](../../scripts/migration/rehearsal.py) used a fresh PostgreSQL volume. The [fixture and probes](../../scripts/migration/drill_probe.py) checked the reconciled catalog against the [baseline](../migration/baseline.json), populated all 34 reference tables, reconciled 20,000 distinct auth/profile/student mappings and 100,000 enrolments, and checked a separate teacher mapping. Catalog coverage includes 302 column definitions, 50 foreign key targets and ordered primary keys including four composite keys.

| Expanded drill step | Result |
| --- | --- |
| Stop backend writes and capture a PostgreSQL custom-format dump | Dump took 0.90 s |
| Restore candidate in a single transaction and reconcile | 2.01 s. Public table counts, row digests and sequence last values matched |
| Switch candidate into the active database name with backend stopped, then alter one student | Detected the single-row change and rejected the candidate |
| Restore a clean database and reconcile | 1.97 s. All compared values matched again |
| Switch back, restart, check catalog, roster, original row, login and four authenticated endpoints | Passed. 8.54 s from start of clean restore through HTTP verification |
| Full interval from stopping the backend through final verification | 14.00 s including candidate restore and deliberate failure |

An earlier restore also passed with 0.95 s dump, 2.12 s candidate and 2.13 s rollback. These times describe a frozen synthetic Django database. The drill did not import a live Supabase export, transfer production credentials or files, replay concurrent writes, or establish recovery guarantees. A reviewed, sanitized source-to-target rehearsal must still validate every mapping, permissions, identity recovery, storage, write freeze or delta replay and cutback criteria before any production change.

## Original UI and device checks

| Area | Passed locally | Coverage limit |
| --- | --- | --- |
| Administration | Four roles, MFA, 38 tab visits, school/session/holiday CRUD, edits to departments, courses, teachers, students and venues, datesheet generation and save, department administrator creation, Mailpit verification, approval, revocation and removal, audit refresh and CSV export | Tab visits alone do not prove every action, error state or visual layout |
| Bulk operations | XLSX templates downloaded, filled, uploaded and verified for schools, departments, courses, teachers, students, venues, sessions and holidays. Quoted CSV and legacy XLS school imports passed. All ten synthetic rows were cleaned up | Very large or malformed files still need representative fixtures |
| Academic workflows | Attendance visible to student, awards import/export, manual exam marks, assignment publication and submission, resources, bookmarks, leave approval and revocation, library request, notices and elective add/drop | Existing scheduling rules retained |
| Documents | Generated single and double layout, landscape and multipage exam PDF previews including absent, decimal and zero marks. A4 student, teacher, venue and seating output. Android seating PDF measured 23,706 bytes | Structural and size checks only. External university variants, visual pagination and physical printing remain open |
| Offline | Warm service worker shell loaded offline, API responses were absent from cache, offline API requests failed closed and authenticated courses returned on reconnect | No evidence of offline editing, queued writes or conflict recovery |
| Android 15 debug emulator | Native picker selected the expected file and returned matching bytes through a test input. Same-code version 1 to 2 upgrade with the same disposable key preserved device ID and session. NotificationManager matched the local event while the app was hidden and alive | Release signing and updater, physical devices, deep links, killed-process delivery and real FCM remain unverified |
| Delivery and AI | Local verification and recovery mail, isolated push feed, MiniLM retrieval over 264 passages and local Qwen passage selection through the UI | No external SMTP, Firebase delivery or production model quality and load qualification |

## Release blockers

1. Production authentication and portal access remain gated in [portal.py](../../api/campus/portal.py) and [views.py](../../api/campus/views.py). The [mail service](../../api/identity/services.py) also guards unconfigured delivery. Complete secure provider configuration and test recovery, sessions and notifications in a separately authorized environment.
2. Review [anonymous seating access](seating-remediation.md) separately. No live policy was changed. Repeat role-based list and object checks across departments and publication races on representative staging data. Local competing publications produced one commit and one stale result. Anonymous exposure, unauthorized access or two successful writes at the same revision must block release.
3. Run the full ARM64 overlay on a native ARM64 host with a compatible kernel. Verify both Redis services, persistence, restarts, workers and workload performance without suppressing safeguards. Repeat the load and recovery exercises against the deployment topology.
4. Complete the sanitized migration and cutback rehearsal described above, set recovery and capacity targets and verify monitoring. Qualify the release Android package, live test providers and representative print and offline use cases before sign-off.

## Reproduction

Use an isolated checkout with the [local setup](local-delivery.md), local images built and synthetic accounts seeded. Run the browser checks sequentially because logins can invalidate earlier sessions. The [foundation workflow](../../.github/workflows/foundation.yml) lists dependencies and commands for the main browser checks. The admin drill uses a separate project on loopback port 8193. The migration drill creates and removes its own random Compose project.

```sh
python -m unittest discover -s scripts/migration
python -m pip install cryptography==49.0.0
python scripts/migration/rehearsal.py
docker info --format '{{.Architecture}}'
docker compose --env-file .env.m2.local -f compose.base.yaml -f compose.arm64.yaml -p acadex-arm run --rm --build tests
```

For the diagnostic mixed run only, add `-f compose.emulated.yaml` after the ARM64 overlay and use project `acadex-mixed`. Keep native testing on separate volumes. For emulator coverage use [Android setup](../../scripts/migration/android_local.py), run [Android smoke tests](../../scripts/migration/android_smoke.cjs) with CAMPUS_PICKER and CAMPUS_BACKGROUND both set to 1, then run [the upgrade drill](../../scripts/migration/android_upgrade.py).
