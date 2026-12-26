# Acadex local integration report

For current results and release gates, see the [production readiness report](production-readiness.md). This document records an earlier integration pass.

The local build serves the existing React screens at [127.0.0.1:8093](http://127.0.0.1:8093/). Use the generated accounts in campus-accounts.local. Keep that file, mail links, and .env.m2.local private. All sample addresses end in example.invalid. This deployment is for synthetic data only.

## Reproduce the full local stack

Run npm ci if frontend dependencies are missing. Use Docker Desktop with Linux containers, KVM available to Docker, Python, Node and Chrome. The first build downloads the public SDK, system image, dependencies and models. Run these commands from the repository root.

~~~powershell
python scripts/migration/start_campus.py --generation --android
python scripts/migration/android_local.py
node scripts/migration/android_smoke.cjs
~~~

Omit both flags and the last two commands for a browser-only stack with semantic retrieval. The model volume is external to Compose and retained on shutdown. Android builds use a disposable debug signing key. Recreate the disposable emulator if a new signing key conflicts with an earlier APK. The release app, updater and Firebase configuration are excluded from the build context.

## Implementation and trust boundaries

* The Android 15 test app uses package com.acadex.campus, a WebView and the existing React sign-in, dashboards, file selection and JavaScript bridges. ADB reverse and a private Docker network carry loopback traffic. Only the emulator container has access to KVM. The APK depends on this development network.
* The Android feed checks the Django session and device ownership. It returns up to 50 events since registration. The emulator polls every five seconds while the process runs and deduplicates event UUIDs before display. This does not test Firebase routing or wake a terminated app.
* Celery delivers verification and recovery mail to the private Mailpit inbox. Academic alerts send a generic link to synthetic recipients without grades or names. Identity delivery and alert delivery have separate schedules. A crash after SMTP acceptance can cause a retry.
* FastAPI chunks the bundled public corpus and embeds it with MiniLM. PostgreSQL stores a 384-dimensional pgvector copy of 264 unique passages. Runtime similarity ranking uses the in-memory matrix. The optional Qwen model selects a sentence constrained to the retrieved text and returns its source passage with a reference. If it times out, the service returns extracts. The AI containers have no production credentials or student database access.
* The original Library controls send staff requests. Only staff operations change circulation counts. The award-roll lock prevents accidental typing until Edit is clicked or the tab is remounted. It does not finalize marks. The department seating display now requests the venue department identifier used by its existing filter. Exam placement and scheduling rules are unchanged.

## Verification scope

Run the scripts sequentially because signing out a shared test account can revoke a parallel session. The browser scripts use Playwright and synthetic accounts with normal session and MFA checks. Repeated runs can reach the normal login throttle. Allow the ten-minute window to expire before retrying. See [the browser and backend commands](react-migration.md#verification). Set CAMPUS_SEATING=1 only on the isolated single-date synthetic roster. The test publishes a plan when none exists and checks the student seat. The scripts add synthetic records and leave them available for inspection.

| Area | Evidence |
| --- | --- |
| Django and PostgreSQL 19 | 43 tests passed, including authorization, identifier mapping, catalog checks, device ownership and concurrent seat publication |
| React | 43 tests passed across nine files with a 20-second test timeout. TypeScript passed. Targeted ESLint reported 22 warnings and no errors |
| Original Chrome UI | Four roles, 38 tab visits, privileged MFA, sign-out, attendance, assignment upload, submission, resource bookmark, notices, leave review and revocation, elective enrolment and withdrawal, library request, award roll, manual ESE results, seating and assistant response |
| Administrative data | Created, edited and removed synthetic schools, sessions and holidays. Downloaded, filled and reimported a school Excel template, then removed the test school |
| Files | Award-roll template download, import and export passed. The ESE preview extracted the expected student identifier and total from a generated two-subject PDF using the bundled PDF.js worker. The preview was cancelled before writing the unregistered fixture. Manual ESE entry was saved and viewed separately |
| Android 15 | KVM emulator booted, debug APK installed and launched, original sign-in reached the student dashboard, device registration succeeded, saved download bytes matched the fixture and Android NotificationManager recorded the exact event UUID. Mailpit captured the corresponding redacted email |
| Email | Verification and password reset returned HTTP 204 from captured links. The test creates the synthetic signup and recovery requests through Django, then opens the original React pages at phone width. Mailpit also received generic updates |
| AI | The administrator UI rendered a local Qwen-selected answer. Three direct service checks covered account recovery, exam schedules and attendance |

## Release limits

Supabase, Vercel and the release Android package were untouched. Delivery used Mailpit and the local Android feed. This is a local integration build. Full browser coverage of the remaining administrative edits, other bulk imports and exports, varied PDF layouts, printing, offline recovery, all error states, accessibility and visual parity remains incomplete. Native file selection, app upgrades, external deep links, physical-device behavior and background delivery require separate validation. The production data import, rollback rehearsal, security review, anonymous seating remediation, department boundaries, concurrency release checks and native ARM64 qualification remain release gates.

## Changes by area

| Area | Main paths |
| --- | --- |
| Local deployment | compose.campus.yaml, compose.android.yaml, compose.generation.yaml, deploy/nginx.conf, scripts/migration/start_campus.py |
| Django | api/campus/portal.py, commands.py, rpc.py, student_life.py, tasks.py, tests.py, management/commands/index_public_help.py, api/foundation/settings.py and worker.py |
| Original React screens | src/components/student/StudentLibraryTab.tsx, src/components/teacher/MarksTab.tsx, src/utils/seatingAlgorithm.ts and pdfParseUtils.ts |
| AI | backend/local_inference.py, deploy/inference.Dockerfile and src/lib/chatbot/help.json |
| Android | android/local-emulator and scripts/migration/android_local.py |
| Test automation | scripts/migration/*smoke.cjs, scripts/migration/local_mail.py and .github/workflows/foundation.yml |

The React root and Django health endpoint returned HTTP 200 during the earlier integration run.
