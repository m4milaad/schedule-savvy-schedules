# Acadex campus development stack

Use synthetic data only. The Django adapter still has a development/test guard. Keep that guard in place until a separate production review.

## Running the branch

1. Start Docker Desktop. Run `python scripts/migration/start_campus.py` from the project root. The script adds missing random values to the ignored `.env.m2.local` file. It builds the backend, provisions runtime roles, seeds local accounts, indexes public help and starts the encrypted snapshot service. A fresh worker needs about 30 seconds to complete a scheduled mail cycle.
2. Run `npm run dev` in a second terminal, or `node node_modules/vite/bin/vite.js` if packages are installed and npm is unavailable. Open [React](http://127.0.0.1:8080/). Separate Firefox profiles keep the five synthetic sessions independent. Cookies for 127.0.0.1 span ports.
3. Sign in before opening [Swagger UI](http://127.0.0.1:8080/api/v1/docs/) or [OpenAPI](http://127.0.0.1:8080/api/v1/schema/). [Health](http://127.0.0.1:8080/api/v1/health/) checks Django and PostgreSQL. The API proxy on 8092 serves no React assets.
4. Open [Grafana](http://127.0.0.1:3000/d/acadex-health) with the initial username `admin` and `M2_GRAFANA_PASSWORD` from the private env file. Grafana persists its own password after initialization. Prometheus has no host port.
5. For repeat starts with the same images use `--no-build`. The optional `--portal` switch starts a React bundle on 8093 for offline tests. `--android` also enables this bundle. `--generation` adds an optional local model.

After setup, run these commands from the repository root. React runs locally on port 8080.

```powershell
docker compose up -d
docker compose ps
docker compose exec -T backend python manage.py verify_runtime_scope
docker compose run --rm --build tests
python scripts/migration/verify_backup.py
```

The live policy check uses the seeded assignment and rolls its writes back. The Django test runner uses a separate test database. GitHub Actions also exercises the opt-in portal with Playwright. Frontend tests use Vitest. No remote releases are triggered by the startup script.

## HOD review and timed award rolls

The Django campus stack has a separate `hod` role. The seeded Computer Science HOD signs in with `hod@example.invalid`. Find the generated password and authenticator setup key under `hod` in the ignored `campus-accounts.local` file. Add the setup key to a TOTP app, then enter its current code at sign-in. Keep the file private. The department administrator cannot approve award rolls.

A super admin can create another HOD in **Manage Admins** by selecting **Head of Department** and a department. After the new user verifies their email, open **Authenticator help** in **Manage Admins**, enter the person's email and your own authenticator code, and give them the setup code in person. It works once and for a short time. The same button helps someone who lost their phone and recovery codes. If the only super admin is locked out, run `docker compose exec backend python manage.py enroll_authenticator` at a private local terminal. Public signup cannot create HOD accounts.

The HOD can also approve or reject leave for teachers in the same department under **Leave requests**. The department administrator can still decide the same requests. Whoever decides first settles it.

1. The assigned teacher selects **Award Roll**, chooses the course, sets components totaling 100 and saves a private draft. A submission must contain complete marks for every active student. The server calculates the totals and grades.
2. Choose release after approval or select a future date and time in the browser's time zone. **Submit to HOD** freezes the scores and schedule for review. Withdrawal cancels the approval and returns the roll to draft.
3. The HOD reviews each student's component scores and total under **Marks review**. Return with a reason or approve the displayed revision. A stale review must be refreshed. Approval after the chosen time queues release immediately.
4. Celery checks every 15 seconds for approved rolls that are due. It checks the teacher, HOD and roster again. An invalidated roll goes back for correction. Successful releases update the student results and notifications together. A previously released score remains visible until its replacement is released.
5. Students open **Marks** for their own published results. The workflow covers the course award roll. Assignment feedback and separately imported ESE results follow their existing processes.

Run `python scripts/migration/firefox_qa.py --suite marks` with the local Firefox test dependencies to verify the workflow against a temporary database. The Django suite also checks department boundaries, changed enrolments and two students receiving different scores.

## Approvals, library, timetable and reminders

- **Approvals:** super admins and department admins confirm people who signed up and verified their email. A student needs a matching record in the department first.
- **Library:** admins add books, issue copies and take them back. A late book costs `LIBRARY_LATE_FEE` rupees a day (1 by default). Acadex shows the fee but does not collect money.
- **Timetable and exam duty:** admins plan both. Two classes cannot share a teacher, a room or students at the same time.
- **Next semester:** changes only the semester number. Semesters 8 and 12 are the last.
- **Attendance reports:** approved leave is filled in for the teacher, but it still counts as a missed class in the percentage.
- **Reminders:** once, the day before an exam, an assignment deadline or a due book, between 8:00 and 20:00.
- **Email:** updates are collected into one message for each person. Each person can turn this off in their profile. Security emails always go out.
- **Questions about marks:** `mark_queries` has no row-level security policy in PostgreSQL. Django alone checks that only the student and the course's teacher can read a question.

## Firefox and notifications

The Compose project is `acadex`. Compose supplies the instance suffix in names such as `acadex-worker-1`. Use service names with `docker compose exec` so a container replacement does not break scripts. On workstations with existing acadex-m2 volumes, stop the old project and migrate those volumes before starting the renamed stack. A project rename by itself does not migrate volumes.

Use the administrator dashboard's **Audit log → Open Grafana** shortcut in Vite. Sign in to Grafana separately. The application never places the password in the URL or the React bundle. Local monitoring is restricted to the machine running Docker.

| Change | Recipient and next action |
| --- | --- |
| Course assigned or removed | The linked teacher gets the course code and title. The open dashboard refreshes course options |
| Enrolment or withdrawal | The student gets a confirmation. Inactive or unchanged enrolments do not trigger repeat messages |
| Leave application | Department admins can review student and teacher requests. Teachers can review students in their courses. Applicants receive decisions |
| Library request | Department admins review pending issues, renewals and returns. Stock changes only on confirmation. Declining a request informs the student |
| Academic changes | Relevant students receive updates on attendance, marks, ESE results, notices, materials, deadlines and seats. Teaching staff also receive exam scheduling changes |
| Assignment submission or grade | The teacher can open the work from the bell. Students can open feedback |
| Campus holiday | Approved users receive calendar changes |

Notifications cover specific business events. Auditing, authentication alerts and infrastructure monitoring have separate audiences. Reading a record or changing a UI filter does not broadcast an event. The request queue is independent of bell dismissal. Existing library alerts created before the queue migration do not create pending work retrospectively.

### Repeatable browser tests

Build the local stack first. The browser tests need Node, the project dependencies, playwright-core and otpauth on NODE_PATH, and the Playwright Firefox binary. The bulk suite also uses xlwt. Run `python scripts/migration/firefox_qa.py` from the repository root. Use `--suite admin`, `--suite security`, `--suite delivery` and `--suite bulk` for separate checks. Each run creates its own Compose project with disposable storage, binds only loopback ports 18080 and 18092, and removes its own test volumes on completion. Do not share the synthetic logins with real systems.

The course reassignment test and the request review test use separate Firefox contexts. The Firefox bulk test exercises print media and downloads the app-generated seating PDF. Chromium is required for the separate Playwright page-to-PDF assertion.

## Design and trust boundaries

The core is a modular Django and DRF monolith with accounts, identity, campus and examinations modules. React and TypeScript call the versioned API through Vite and Nginx. Celery handles asynchronous outboxes. The planner and FastAPI inference service run separately. The existing React compatibility adapter and generic table commands still need decomposition into domain-specific use cases. Prefer explicit policy methods, transactional use cases and small, testable adapters when introducing new functionality.

| Layer | Local controls | Remaining work before production |
| --- | --- | --- |
| Edge | Loopback host bindings, API-only Nginx, request and body limits, proxy header replacement | TLS termination, trusted client IP mapping, real load tests and upstream abuse protection. Local requests can share one source IP |
| API | Django session and CSRF cookies, JSON input checks, per-address and per-account windows, administrator MFA, private responses | Review public registration, add durable session inventory and test all client origins. Swagger assets currently use external hosting |
| Application | Explicit scopes and course checks, Argon2id on new passwords with upgrades on successful login, single-use 20-minute recovery, upload format checks | Broader permission matrix, malware scanning, quarantine and content sanitization. File signatures alone cannot establish safety |
| Services | Dedicated password-protected Redis instances, JSON-only Celery tasks, scheduled mail heartbeat, internal planner and inference networks, public-source answer constraints | Service identities, encrypted transport, adversarial AI evaluation, dependency provenance and signed images |
| Data | Runtime PostgreSQL roles without superuser privileges, transaction-scoped RLS on attendance, marks, submissions and device tokens, authenticated AES-GCM attachment encryption, daily encrypted snapshots | Remaining tables need policy review. RLS relies on the API binding the correct actor. Restrict broad API grants further, protect OTP keys and other personal fields, use independent key custody and off-site retention |
| Monitoring and response | Audit deletion denied through Django, Grafana trends, Prometheus rules for outage, failed logins and pending alerts, local Mailpit | External alert routing, immutable audit retention, worker and backup alerts, incident drills and agreed recovery targets |

Android release settings disallow cleartext and backups. The separate emulator remains a development environment. Device validation and release signing still require separate review.

## Recovery and key handling

The backup service checks hourly for a missing UTC-day snapshot while the stack is running. It writes only encrypted dumps to the snapshots volume, verifies decryption and parses the archive before publishing it. The recovery test uses an isolated temporary PostgreSQL server with no network and checks for applied migrations. It does not perform a production switchover or certify every record.

Keep `M2_BACKUP_KEY` and `M2_UPLOAD_KEY` backed up separately in protected storage. Losing either can prevent recovery. Do not regenerate the env file, rotate keys without a migration, print resolved Compose configuration into logs or remove persistent volumes. The local setup has no automatic deletion policy. Monitor disk usage. Database and backup keys are co-located for development only.

The first encrypted attachment migration is one-way. Retain the original key with every applicable archive. File names and record metadata remain in the database. Only authorized readers should receive decrypted content. The local worker and monitoring exporter do not receive the file key.

## Operations and security dashboard

Open [Grafana](http://127.0.0.1:3000/d/acadex-health) for the last hour of data. Prometheus samples every 15 seconds. Allow two samples for rates. The dashboard is provisioned from deploy/monitoring/status.json. After editing the file, run `docker compose restart grafana` to refresh the home view.

- The exporter reads Linux cgroup v2 counters for each Acadex service through the read-only host cgroup namespace. No Docker socket is mounted. CPU usage of 100% means one core. RAM includes file cache. Replicas in the same service group are combined. Add new services to the group list in api/foundation/metrics.py and set their cgroup_parent in Compose.
- Process status measures whether a group is populated. It does not guarantee readiness. Optional profiles and one-off tasks appear only while running and may finish between samples.
- NGINX sends status and elapsed seconds to a private Unix datagram socket. Health checks are excluded. Times include transfer time and are estimates from histogram buckets. Samples during exporter downtime can be lost.
- The read-only database monitor uses aggregate PostgreSQL statistics and the acadex_status view. Probe time measures SELECT 1 on an established connection. Security event history reflects changes in counters after monitoring began. No IP addresses, account names or request paths are exported.
- Alert rules show in Grafana. Alertmanager sends firing and recovery notices to [the shared local Mailpit inbox](http://127.0.0.1:8025/). Default thresholds include 10 denied logins in 10 minutes, pending security mail for 5 minutes, connection usage above 80% for 5 minutes, and a stopped persistent service for 1 minute. Slow API requires p95 above 1 second for 5 minutes with at least 20 requests in the rolling 5-minute window. Five or more 5xx responses in 5 minutes sustained for a minute also trigger an alert.
- The stack cannot report its own complete outage while Grafana or Prometheus is unavailable. External uptime monitoring is needed for that case.

### Local email delivery

Use **Mailpit inbox** in Grafana or open [Mailpit on port 8025](http://127.0.0.1:8025/). Sign in with username `admin` and `M2_MAILPIT_PASSWORD` from the private `.env.m2.local`. Run `python scripts/migration/setup_acadex.py` before the first startup or when upgrading from a separate alert inbox. This creates the ignored NGINX credential file. Credentials are separate from Grafana.

One Mailpit service handles account emails and monitoring alerts. Filter by recipient `operations@acadex.invalid` for alerts. The latest 500 messages share the existing alert_mail volume and survive container replacement. This includes verification and recovery links, so keep access private. NGINX protects the loopback web UI and API. Neither the raw Mailpit HTTP port nor SMTP port is published directly. No email leaves this machine.

Prometheus sends all firing rules to Alertmanager. Notifications to operations@acadex.invalid are grouped by rule and service. The first message waits 10 seconds. Group changes and recoveries are sent at one-minute intervals and persistent alerts repeat every four hours. A short incident that clears during the initial wait may produce no email. Monitor the delivery path separately for production use. Alertmanager cannot send notices while it or its SMTP destination is down.

### PostgreSQL slow queries

The PostgreSQL / Slow queries section covers top-level application statements from acadex_api and acadex_worker. The campus overlay preloads pg_stat_statements. The migration job sets up two restricted functions for the metrics role. Grafana shows numeric PostgreSQL query IDs, call counts, peak and mean execution times. Statement text, arguments and session details are excluded from the exporter, dashboard and email. PostgreSQL retains normalized statements internally. Authorized database operators can match a fingerprint to queryid in monitoring.pg_stat_statements inside the database.

The threshold is 500 ms. A sampled active query, a new execution peak, or an interval mean reaching the threshold triggers SlowPostgresQuery. Recent execution signals stay active for two minutes. Statistics are sampled every 15 seconds, so an isolated slow execution below an earlier peak can be obscured by faster calls in the same interval. The first scrape sets a baseline. StatementMetricsUnavailable fires after one minute without statement statistics while database monitoring is reachable.

Peak, mean, call counts and the number of slow fingerprints reflect cumulative PostgreSQL statistics for retained entries, independent of the Grafana time picker. An entry can remain visible after recovery. The exporter publishes detailed series for the ten highest means and ten highest peaks per scrape. It does not reset database statistics.
