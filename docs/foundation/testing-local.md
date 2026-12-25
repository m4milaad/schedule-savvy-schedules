# Test the original Acadex UI with Django

See the [MFA and alert testing guide](security-verification.md) for authenticator setup, recovery and local notification checks.

Open [the local React app](http://127.0.0.1:8080/) in a private browser window. Use synthetic records only. The Docker portal uses the original React screens with the Django adapter. Its API requests go to the same origin under /api/v1/. Keep the server on loopback.

## Sign in

In a private project terminal run `node scripts/migration/test_accounts.cjs` to see the four synthetic logins and the current six-digit codes. Run again after the displayed interval to refresh the codes. This requires the local test dependency otpauth and is separate from the web application. Avoid recording or sharing the terminal.

Open the ignored file `campus-accounts.local` in the project root in a private editor. Use the email and password in the same role entry. Keep this file private. It contains local test passwords and authenticator secrets.

| Account | First test |
| --- | --- |
| student@example.invalid | Open My courses and check attendance, marks and assignments |
| teacher@example.invalid | Record attendance for the seeded student and confirm it from the student account |
| department_admin@example.invalid | Check the department roster and seating scope |
| admin@example.invalid | Check institutional management, approvals and the local AI assistant |

For each administrator role, add its own `authenticator` value as a manual time-based setup key in an authenticator app. Enter the current six-digit code at sign-in. Wait for the code to roll over before reusing the same account. Login allows 24 requests per email and 60 per client address in ten minutes. After three failed attempts, cooldowns increase from 5 seconds to 30 seconds, 2 minutes and then 10 minutes. A valid password challenge awaiting MFA does not count as a failure. Use separate browser profiles to test multiple roles at once. Both localhost ports on 127.0.0.1 share cookies.

## Live assignment review

Open teacher and student dashboards in separate browser profiles. Publish an assignment for their shared course, then upload a PDF from the student dashboard. The assignment owner can use **View submissions** in the live alert, the notification bell or the assignment row. The list shows the latest work for each student. A resubmission replaces the file and refreshes an open list. PDF files support browser preview. Other uploaded documents are available for download.

The local campus overlay starts Django under Uvicorn to serve authenticated event streams. Redis publishes a refresh signal after the database transaction commits. The browser obtains notification details and files through authorized Django requests. A ten-second polling fallback covers disconnected streams. Rollout requires verifying streaming, connection capacity and proxy timeouts on the target infrastructure.

With the local Chrome test dependencies configured, set CAMPUS_SUBMISSION_ONLY=1 and run `node scripts/migration/coursework_smoke.cjs` to exercise both dashboards with synthetic work.

## Registration and recovery

Use a fresh teacher address ending in `@example.invalid` and a unique test password of at least 15 characters. Use the original form's uppercase, lowercase, digit and symbol requirements. Student registration requires a matching unlinked enrolment number and registered email. Verification and approval are separate steps. A department administrator request grants no immediate privileges.

Run `python scripts/migration/local_mail.py` from the project root and enter the synthetic address. Open the link saved to `campus-mail.local` privately. The mailbox is isolated and links expire after 20 minutes. Use a new disposable account for password recovery. Changing seeded passwords breaks the match with the local fixture file. Newly approved administrators require supervised authenticator enrollment through the development management command.

## Start again after a restart

With Docker Desktop running, use `python scripts/migration/start_campus.py --generation` from the project root. This starts the web stack, workers and local AI, seeds missing test accounts and indexes public help. Android emulation is separate.

For frontend development, keep that stack up and run `npm run dev` in another terminal. Open [Vite](http://127.0.0.1:8080/). It proxies /api/ to Django on 127.0.0.1 port 8092. Local email links open Vite by default. To reuse installed Docker images, pass `--no-build` to the startup script. For offline checks or tests that require port 8093, run `python scripts/migration/start_campus.py --portal` with Vite stopped. This serves the bundled app and directs new email links to 8093. The Android option also enables the portal.

## Security boundary

Django checks passwords and issues an HttpOnly session cookie. The original components still use a compatibility interface named supabase. The migrated UI selects the Django implementation and does not need Supabase keys. If Django is down, restore the backend instead of supplying production credentials.

This environment uses HTTP on loopback. Production requires TLS, reviewed proxy and rate-limit handling, secure identity migration, verified mail and push providers, production MFA provisioning and recovery, and a reviewed replacement for the development-only portal gate. Do not expose this local stack publicly.
