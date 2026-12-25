# Acadex React migration to Django

For current results and release gates, see the [production readiness report](production-readiness.md). This document records an earlier integration pass.

## Start and sign in

Run Docker Desktop and use Python 3 from the repository root.

~~~powershell
python scripts/migration/start_campus.py
~~~

Open [Acadex on port 8093](http://127.0.0.1:8093/). Use that host consistently so the CSRF cookie, session and local email links have the same origin. The script builds the React app with VITE_ACADEX_BACKEND=v1. No Supabase environment variables are required. The frontend uses the original App.tsx routes, login, navigation, dashboards, academic tabs, themes, file pickers and print views. The small portal on port 8088 is an older preview.

The startup script generates a private campus-accounts.local file. Use the email and password under student, teacher, department_admin or admin. For administrators, add the authenticator setup key to a TOTP app and enter its six-digit code when the browser prompts. The student and teacher accounts need no additional code. Each administrator code works once. The rate limiter counts login attempts, including MFA challenges. Do not share the local files, add them to Git or use them outside development.

The local accounts use fictitious names, a synthetic student number and placeholder contact information. The student has three enrolled courses and a fourth course available for enrolment. The teacher has a sample assignment and notice. Automated browser checks can write synthetic attendance and local recovery tests can create pending accounts.

## Local account lifecycle

* Student signup requires the original enrolment number and email to match one unlinked student record. Sign up after the department has created that record. Identity linking remains subject to human review.
* Celery sends verification and password reset links to Mailpit over the private Docker network. Use a synthetic @example.invalid recipient. Within 20 minutes, run the first command below, enter the synthetic email and open the link in campus-mail.local. Delivery can take up to 30 seconds. The mailbox is discarded when Mailpit is recreated. Request a new message if needed.
* The original administrator page supports staff approvals. Verify the email first. A teaching account requires one unlinked teacher with that address in the department. The separate student review command signs the reviewer in with MFA and submits the selected applicant and record to Django. Check the roster before approving.
* New administrators require supervised authenticator enrollment after verification and approval. Run the last command in a private, interactive terminal. Existing authenticators cannot be overwritten by that command.

~~~powershell
python scripts/migration/local_mail.py
python scripts/migration/review_students.py
docker compose --env-file .env.m2.local -f compose.base.yaml -f compose.campus.yaml exec backend python manage.py enroll_authenticator
~~~

## Architecture and behavior

Nginx serves the original React build and proxies same-origin API requests to Django. The interface still uses the shared client import. In the v1 build, src/integrations/django/client.ts implements the operations used by those screens with Django sessions, CSRF, allowed model projections, FK joins and scoped server commands. The other build retains its existing Supabase connection. No client-supplied column is interpreted as SQL or an arbitrary ORM lookup.

| Area | Implementation |
|---|---|
| Identity | Auth UUID, profile UUID, student UUID and teacher UUID remain separate. Reviewed links resolve legacy calls that pass a profile ID. |
| Academics | Department and roster administration, courses, teaching, self-enrolment, attendance, marks, exam results and leave decisions use PostgreSQL. |
| Teaching materials | Permission-checked uploads and downloads use the local database with a 20 MiB file limit. HTTPS study links are supported. |
| Library | The student catalogue and borrowing history use scoped queries. The Django build sends requests for books, renewals and returns to department staff. The versioned campus API also handles issuing and returning copies. |
| Exams | The original generator still computes dates and gaps. Datesheet saves preserve assigned venues, prefer exact course codes and fall back from BT- to BTCS-. A complete miss rolls back. |
| Seating | The original placement algorithm is shared with the private planner. Publication validates the full roster, room positions and date, locks a department/date scope, checks its revision, saves history atomically and rejects collisions. Clear published seats before changing the related paper. Anonymous access is denied locally. |
| Notifications | Local in-app notices poll every ten seconds. Device registrations are scoped to the current account. There is no live Firebase sender in this stack. |
| Chat | Django calls a private FastAPI search service. MiniLM embeds bundled public university documents and help articles. An optional private Qwen instance selects grounded excerpts. Local pgvector receives a copy of the index. No external provider keys are used. |
| Background work | The mail outbox is consumed by Celery. The task broker and disposable cache use separate Redis instances. |
| Offline | The original service worker caches static assets and bypasses all Django API and file responses. A valid online session is needed for private operations. |

See [the architecture decision](../architecture/0001-acadex.md) and [OpenAPI](openapi.yaml). The compatibility endpoints at /api/v1/portal/ use action-specific JSON and are disabled outside development and test. The separate /api/v1/campus/ API supplies scoped form choices and commands. Its earlier alternate React entry point is disconnected.

## Verification

The PostgreSQL 19 development volume and a fresh temporary database passed the schema comparison against docs/migration/baseline.json. It checks the presence of 34 public tables, the type name and nullability of 302 columns, ordered primary keys including four composite keys and 50 FK targets. References to auth.users.id map to accounts_user.id. Additional local fields, including reviewed profile links, are allowed. PostgreSQL uses the native app_role enum, integer arrays and pgvector with a 384-dimensional column.

This check does not compare live records, every index, default, trigger, function, grant, RLS policy or query plan. Original Supabase data and deployments have not been altered. No production cutover has been rehearsed.

The local test run passed 43 Django tests and 43 frontend tests across nine files. Browser smoke coverage spans four logins and logouts, 38 tab visits and a teacher attendance write checked through a student session. The phone-width checks covered login, student and teacher dashboards at 390 pixels. Local email verification and reset each returned HTTP 204. The PostgreSQL concurrency test produced one commit and one stale result for competing seat publications. TypeScript, migration drift, OpenAPI validation and schema file comparison passed. Lint on changed frontend files had warnings. Tab visits alone do not exercise every action, import, export or visual state.

~~~powershell
docker compose --env-file .env.m2.local -f compose.base.yaml -f compose.campus.yaml run --rm --build tests
$env:VITE_SUPABASE_URL='https://example.invalid'
$env:VITE_SUPABASE_ANON_KEY='fixture'
npm run test:run -- --reporter=dot --testTimeout=20000
node_modules/.bin/tsc.cmd -p tsconfig.app.json --noEmit
npm install --prefix .taste-skill/checks --ignore-scripts --no-audit --no-fund playwright-core@1.66.1 otpauth@9.6.0
$env:NODE_PATH=(Resolve-Path .taste-skill/checks/node_modules).Path
$env:CAMPUS_WRITE='1'
node scripts/migration/campus_smoke.cjs
node scripts/migration/coursework_smoke.cjs
node scripts/migration/delivery_smoke.cjs
~~~

See [local integration and verification](local-delivery.md) for the Android APK, optional model, delivery tests and coverage limits. CAMPUS_WRITE=1 marks attendance for the seeded class and exercises temporary school, session and holiday records. The coursework test also creates and updates synthetic records. Run only on synthetic data. The browser test requires Chrome. CI is configured in .github/workflows/foundation.yml. No remote workflow was dispatched.

## Release status

Keep the deployment on its existing backend until the production authentication and data migrations have a reviewed import, backup, test restore, rollback and reconciliation process. Validate scoped access across the full dataset, real MFA recovery, monitoring, file storage, mail delivery, push delivery, model retrieval, workload performance and native ARM64. Review [the seating policy proposal](seating-remediation.md) separately. The production seating policy has not changed.

The release Android shell still loads bundled content on appassets.androidplatform.net. The separate debug APK uses the loopback Django origin with the original React app. A release build still needs HTTPS origin, WebView session, update, notification, deep link and physical device verification.
