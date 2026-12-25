# Milestone 2 • Verification and security assessment

20 December 2026 • local development only

## Executed checks

| Check | Actual result |
|---|---|
| AMD64 Docker suite, PostgreSQL 19, two Redis servers | 17 passed in 0.866 seconds of test execution, excluding containers/build/startup |
| ARM64 Django and PostgreSQL under emulation, AMD64 Redis | Same 17 passed in 14.915 seconds of test execution. ARM64 API image and aarch64 database verified |
| Entire ARM64 stack under local emulation | Blocked. Both Redis processes detected ARM64-COW-BUG and stopped to protect data. No safety check was disabled |
| Generated OpenAPI 3.0.3 | Validation with fail-on-warn passed and exported document matched fresh generation |
| Schema/migration consistency | makemigrations --check --dry-run passed. Initial auth, accounts, examinations and sessions migrations applied to fresh PostgreSQL 19 test databases |
| Running Gunicorn checks | Health 200. Anonymous me, departments, schedule, schema and Swagger 403. Private response used no-store |
| Redis checks | Distinct server run IDs, both eviction policies, memory thresholds and broker AOF verified |
| Package verification | pip check passed. No vulnerability scan or security certification implied |
| Deployment check with production-like environment values | Two outstanding warnings W005 and W021. Subdomain HSTS and preload are intentionally off pending domain review. The strict warning gate fails |
| Existing milestone baseline | 5 offline Python tests passed |
| Existing frontend | 43 Vitest tests passed in 9 files, TypeScript project check passed. Existing PDF legacy-build warning remains |
| GitHub workflow and real Android device | Workflow added, not dispatched. Android source unchanged and no device test performed |

## Coverage and limitations

The tests exercise all four reconciled roles with explicit list filtering and individual object checks for the profile, department and datesheet resources. They cover incorrect links, unapproved and revoked profiles, additional or missing grants, unknown roles, unscoped staff, inactive users, peer students, unrelated enrollments, cross-department assignment and venue handling, filter boundaries and anonymous requests. The test harness uses Django session fixtures plus an actual password-based Django test-client sign-in and logout. No test login endpoint, bypass flag, trusted identity header or seeded production credential exists. Only the isolated test client uses force_login.

A schedule test checks that querying a one-item page and four-item page takes the same number of SQL statements and no more than six, including session and permission lookup. This is a regression check, not a throughput or latency benchmark. The database outage test intentionally emits a sanitized failure event without the underlying database message.

Model tests exercise all four ordered key shapes, a real tuple lookup, modeled source fields and FK target mapping against the versioned Milestone 1 baseline. Public records, object storage and external identity providers were not copied. The schema is a subset intended for an isolated application. No source-to-target data parity or native ARM64 performance claim is made.

## Architecture checks

Each pinned image index listed linux/arm64. The actual emulated Redis startup failure supersedes manifest-only claims of compatibility. Test on a native ARM64 Linux kernel with the same images before production. Confirm independent Redis startup, replication or recovery policy, AOF rewrite, restart durability and memory pressure behavior on the target. Never suppress the Redis warning. Production capacity and OCI availability remain unverified.

The following test projects use distinct volumes and networks. Do not use a production Compose environment or existing data volume.

~~~powershell
docker compose --env-file .env.m2.local -f compose.base.yaml -p acadex-arm -f compose.arm64.yaml run --rm --build tests
docker compose --env-file .env.m2.local -f compose.base.yaml -p acadex-mixed -f compose.arm64.yaml -f compose.emulated.yaml run --rm --build tests
~~~

The second invocation is diagnostic only. The two temporary architecture projects were stopped after verification. The primary localhost stack was left running.

## Explicit production release blockers

| Blocker | Required exit evidence |
|---|---|
| Anonymous seating access | Owner-approved change, restricted ACLs and RLS verified with real low-privilege test identities and regression checks for mobile, RPC, exports and Realtime |
| Cross-department authorization | Confirm courses, shared venues, exceptional access and roles with owners. Prove negative cases across every legacy surface and each migrated domain. Passing three read projections does not cover every workflow |
| Concurrent seating publication | Stable scope locking, expected revisions, immutable audit history, atomic notification diff and stale-writer rejection in transactional race tests. Existing unique indexes alone are insufficient |
| Target architecture | Native ARM64 Redis and full application validation, TLS decisions, non-owner credentials, backup and restore evidence, load tests and release approval |

The [separate seating proposal](seating-remediation.md) is a review document only. None of the unresolved policy or publication changes were applied.
