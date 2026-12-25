# Acadex • Milestone 2 implementation report

This is a historical baseline. See the [accepted architecture](../architecture/0001-acadex.md) and [identity increment](identity.md) for the current development stack.

**Scope** — Isolated read-only Django foundation on the migration branch. The existing React and Android clients, preview routes, examination rules, Supabase and Vercel remain unchanged. No production credentials, SQL, data imports or deployments were needed.

## Running the development API

From the project root, use Python 3 and Docker Compose. The setup script generates a private, Git-ignored .env.m2.local once. Do not reuse it in staging or production. The existing preview on port 8088 is separate.

~~~powershell
python scripts/migration/setup_acadex.py
docker compose --env-file .env.m2.local -f compose.base.yaml up -d --build --wait backend
curl.exe http://127.0.0.1:8092/api/v1/health/
docker compose --env-file .env.m2.local -f compose.base.yaml run --rm --build tests
~~~

The tests create an isolated test database with synthetic users and records, then Django removes that test database. Nothing seeds the running development database. To stop only this project and retain volumes, use the following command.

~~~powershell
docker compose --env-file .env.m2.local -f compose.base.yaml stop
~~~

Only the loopback backend port is published. The other three services use an internal network. Use the v1 Dockerfile and Compose file together. The default legacy manage.py entry point still targets the preview unless DJANGO_SETTINGS_MODULE is explicitly set to foundation.settings, as the v1 image does. Never point either application's migrations at the other database or at Supabase.

## API contract

[Generated OpenAPI 3.0.3](openapi.yaml) is usable offline without any credentials. Swagger UI at /api/v1/docs/ and the machine-readable schema at /api/v1/schema/ require a signed-in Django session. Swagger uses the package's default externally hosted UI assets. Review or self-host these before sensitive deployments.

| GET route | Access | Result |
|---|---|---|
| /api/v1/health/ | Public | Minimal status after a PostgreSQL query. Redis service health is monitored separately by Compose |
| /api/v1/me/ | Active, approved and unambiguous identity | Account UUID, profile UUID, name, role, department UUID and nullable student and teacher UUIDs |
| /api/v1/departments/ | Same | Scoped department identifiers and names. Optional search and ordering by dept_name or -dept_name |
| /api/v1/examinations/schedule/ | Same | Datesheet session, exam date, course, department, semester and permitted venue name. No private seating, student or staff records |

Authenticated routes use the acadex_v1_session cookie and private, no-store responses. The running stack has no login, registration, reset or impersonation endpoint. Existing Supabase cookies have no authority here. The authenticated examples run through Django's test client in the isolated suite. An anonymous request correctly receives 403. Introducing account lifecycle or bridge routes belongs to a separately approved milestone.

Both lists use page and page_size, default 25 and maximum 100 rows. Responses contain count, next, previous and results. Schedule filters include session_id, dept_id and course_id UUIDs plus inclusive date_from and date_to in YYYY-MM-DD. Sort by exam_date or course_code, prefixed with a minus for descending. The complete composite key breaks ties. Scope is always applied first. There is no default date range. These are existing datesheet rows, not a new scheduling algorithm or publication state.

~~~http
GET /api/v1/examinations/schedule/?date_from=2030-03-01&date_to=2030-03-31&ordering=exam_date&page_size=10
Accept: application/json
~~~

Malformed, repeated or unknown list parameters return 400. Out-of-scope matches yield an empty list without hidden counts. Unknown routes or pages yield 404. Anonymous or denied academic access returns 403. No application mutation methods are exposed. Unexpected failures and database errors return generic 500 or 503 responses. Authentication and detailed infrastructure errors are not sent back to callers.

~~~json
{"error":{"code":"access_denied","message":"Access denied.","fields":{}}}
~~~

## Architecture decisions

- Separate Django registry and initial migrations protect the preview's existing UUID user and PostgreSQL 17 volume. The v1 custom accounts.User uses a UUID primary key from accounts.0001_initial. Future imports must explicitly supply original UUIDs. Default UUID generation is for new records.
- The [reconciled source baseline](../migration/baseline.json) is authoritative. This is a projection of 14 public tables plus the auth model. It is deliberately incomplete for production imports. The deployed tests compare table names, ordered primary keys, modeled source nullability and outgoing reference targets. Student and teacher profile links are new nullable, unique crosswalks. They never depend on matching email or assuming equal UUIDs. No legacy account data was transferred.
- Django CompositePrimaryKey preserves datesheets(session_id, exam_date, course_id), exam_teachers(session_id, venue_id, teacher_id), student_courses(student_id, course_id, semester) and venue_subjects(venue_id, course_id, exam_date). The read API uses explicit serializers rather than an implicit composite ID.
- The only administrative academic role currently approved in the source enum at institution scope is admin. There is no implicit super_admin translation. Missing, conflicting, multiple or unrecognized role grants deny academic access. A platform superuser flag supplies no academic grant. The approved flag must be true for every role here, a conservative choice pending identity migration.
- Each request resolves its authoritative profile and associated identity links. Unsupported resources and unsafe methods default to denial. The same scope function drives lists and object checks. No extra object-detail URLs were introduced.
- Cache and broker are separate pinned Redis instances. Cache uses 256 MiB maxmemory, 384 MiB container limit, allkeys-lfu, 60-second default TTL, no persistence. Broker uses 512 MiB maxmemory, 1 GiB container limit, noeviction, AOF every second and a separate volume. They are infrastructure only. No protected response caching, queued jobs, worker or Beat was introduced.
- The Docker environment pins the multi-platform Python, PostgreSQL 19 and Redis image digests plus Python dependency versions. No dedicated Celery or production deployment is in scope.

| Role | Departments | Schedule | Profile |
|---|---|---|---|
| student | Own department | Active enrollments within own department | Self |
| teacher | Own department | Explicit teaching assignments within own department | Self |
| department_admin | Own department | All courses within own department | Self |
| admin | All | All | Self |
| Anonymous, pending, revoked, inconsistent or inactive | Denied | Denied | Denied |

Non-global viewers do not receive venue names for foreign or unscoped venues. This conservative treatment and the intersection of enrollment or teaching with department membership need owner review for cross-listed courses and shared venues. No existing frontend workflow has been switched over.

## Configuration and boundaries

ACADEX_ENV must be development, test, staging or production. SECRET_KEY, DB_HOST, DB_NAME, DB_USER, DB_PASSWORD, CACHE_URL and BROKER_URL are required. Compose injects synthetic local values from M2_SECRET_KEY and M2_DB_PASSWORD. Staging and production require ACADEX_HOSTS, enable secure cookies, SSL redirect, HSTS and database certificate verification. HSTS_SUBDOMAINS and HSTS_PRELOAD stay off until authorized for the deployment domain. No trusted proxy header is assumed. The Docker stack is local development only and uses a bootstrap PostgreSQL account. Production needs separate migration and runtime privileges, verified ingress and TLS, service credentials, and restricted infrastructure access.

## Modified files

| Locations | Purpose |
|---|---|
| api/accounts/ | UUID user, grants, profiles, student and staff crosswalks, departments, serializers, read views, initial migration |
| api/examinations/ | Course, venue, enrollment, teaching and composite-key models, schedule query, serializers, initial migration |
| api/foundation/ | Environment settings, WSGI, URLs, authorization, errors, pagination, common responses and tests |
| api/Dockerfile.v1 and api/requirements-v1.txt | Isolated image and pinned package set |
| compose.base.yaml, compose.arm64.yaml, compose.emulated.yaml | Primary development stack and architecture diagnostics |
| scripts/migration/setup_acadex.py | Non-overwriting development secret generation |
| .github/workflows/foundation.yml | Pull-request and manual container checks, schema drift and HTTP smoke checks. No publishing or deployment |
| docs/foundation/ | Report, generated API definition, verification record and separate seating proposal |

## Release decision

**No production release.** See [verification and remaining risks](verification.md) and [proposed seating policy remediation and future publication design](seating-remediation.md). No production actions are authorized by these documents.

**Proposed Milestone 3, awaiting approval** — design and implement the identity lifecycle and approval boundary on synthetic accounts. Confirm authority and department exceptions, verified enrollment and staff crosswalks, email verification, password recovery, administrator MFA, session expiry and revocation, rate limits, auditable approvals, and mobile-compatible session tests. Require negative tests for all roles, explicit handling of previous accounts and no privilege escalation through registration. Any live Supabase remediation, credential migration or client cutover needs separate approval.
