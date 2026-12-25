# Milestone 3 · Identity and background processing

**Development implementation** under [ADR 0001](../architecture/0001-acadex.md). No production migration, client cutover or AI connection. All new paths are in [OpenAPI 1.1](openapi.yaml).

## Run with synthetic data

~~~powershell
python scripts/migration/setup_acadex.py
docker compose --env-file .env.m2.local -f compose.base.yaml up -d --build --wait worker
docker compose --env-file .env.m2.local -f compose.base.yaml run --rm --build tests
docker compose --env-file .env.m2.local -f compose.base.yaml exec -T worker celery -A foundation.worker:app inspect ping
~~~

Use http://127.0.0.1:8092 on one host throughout. The worker starts the API and private dependencies. Run a single local worker with embedded beat. The jobs profile is optional for the read API. Mail goes to the worker's temporary /tmp/acadex-mail directory. Stopping the worker discards the mailbox. Use synthetic accounts only and keep message bodies out of chat, logs and version control. No SMTP provider is configured. The test runner provisions synthetic departments, accounts, academic records and MFA devices in its own temporary database. The development database has no default administrator or seeded roster.

## HTTP contract

All paths below start with /api/v1/auth/ and end in a slash. Keep cookies and send JSON with X-CSRFToken on every POST. Fetch a new CSRF token after login. Successful commands return 204. Invalid input returns 400, denied requests 403 and throttling 429.

| Method and suffix | Inputs and effect |
|---|---|
| GET csrf/ | Returns csrf and sets a cookie |
| POST register/ | email, password, full_name, role (student or teacher), department UUID. Creates a pending profile and verification intent |
| POST resend/ | email. Replaces an outstanding verification token for an unverified account |
| POST verify/ | email and token. Confirms the address without granting access |
| POST review/ | profile_id, decision (approve or reject), record_id only for approval. Requires an approved administrator with TOTP. Department admins are scoped. Rejection deactivates the pending account |
| POST login/ | email, password and otp for administrators or accounts with confirmed devices. Requires verified email, approved profile, exact grant and consistent academic links |
| POST recover/ | email. Returns the same success response for unknown addresses |
| POST reset/ | email, token and new password. Invalidates prior sessions and keeps enrolled MFA |
| POST logout/ | Empty JSON object. Ends this session |
| POST logout-all/ | Empty JSON object. Advances the session generation |

## Implementation and decisions

* api/accounts adds the shared access resolver, verified email, session generation and a partial unique index on lowercase nonempty email. Review duplicate addresses and username compatibility before any real import. Preserve original UUIDs and composite keys. No automatic record matching.
* api/identity contains migrations, session checks, JSON commands, transactional services, security events, mail outbox, Celery jobs and regression tests. Profile decisions lock the subject and record. A reviewer must independently verify the identity associated with the submitted record ID.
* api/foundation wires routes, permissions, settings, worker and permission fixtures. Dockerfile.v1, requirements-v1.txt and Compose include the new app and dependencies. The existing foundation workflow runs the expanded tests.
* Proposed development defaults are a 15-character minimum, one-hour sessions, 20-minute single-use signed tokens and six public attempts per email per action per ten minutes, with 60 per remote address per action. Successful attempts count too. Confirm institutional policy and proxy topology before rollout.
* The mail poll runs every 30 seconds in batches of 25. Send failures leave work pending. An interruption between sending and commit can duplicate delivery. Production needs provider idempotency, bounded retries, alerting and retention rules.

The implementation uses [Django sessions](https://docs.djangoproject.com/en/5.2/topics/auth/default/), [django-otp devices](https://django-otp-official.readthedocs.io/en/stable/overview.html) and recovery patterns described by [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## Verification and unresolved work

27 Django tests passed on isolated PostgreSQL 19, including the original 17 permissions and schema checks. All 43 frontend tests passed across nine files. TypeScript, migration drift, dependency checks, schema validation and generated-file comparison passed. A live worker answered ping and processed synthetic mail into temporary storage. Anonymous me returned 403 and csrf returned 200. No production, native ARM64, Android device or load tests were run in this increment.

Release remains blocked on reviewed MFA enrollment and recovery, protection of device secrets, admin provisioning, real mail delivery, request timing and proxy review, audit retention, concurrent approval stress tests and an identity migration rehearsal. The review API currently requires known IDs. A scoped review inbox and client integration are outstanding. Existing anonymous seating access, cross-department authorization and concurrent seating publication remain separate [release blockers](seating-remediation.md). Native ARM64 verification remains open.

Proposed next work is an isolated identity pilot with a scoped reviewer inbox, supervised MFA enrollment and recovery, concurrency tests and a synthetic migration rehearsal. No client or production switch is authorized by this report.
