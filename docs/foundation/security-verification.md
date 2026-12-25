# Acadex security verification • 21 December 2026

**Local testing only. Production release remains blocked.** All live tests targeted loopback, synthetic accounts, disposable databases and Mailpit. No production credentials, provider messages or remote policy changes were involved.

## Test the controls

Sign in and select your name in the dashboard sidebar. Open **Multi-factor authentication** below **Password** in your personal profile. The public [lost-device page](http://127.0.0.1:8093/security) accepts recovery codes only. Use a separate approved synthetic account for manual enrollment. Changing seeded factors or passwords will invalidate their saved test credentials. The automatic drill uses an isolated copy of the synthetic roster and leaves your everyday test accounts alone.

| Action | Verification | Result |
| --- | --- | --- |
| Enroll as an approved student or teacher | Email, password, then the six-digit code from the new time-based authenticator within five minutes | Confirms the new factor and displays eight recovery codes once |
| First administrator enrollment | Supervised private terminal with the existing enroll_authenticator command | An administrator cannot use the public setup path |
| Replace an authenticator | Password, existing authenticator code and new authenticator code | The old factor stays active until confirmation |
| Recover a lost device | Password, one recovery code and new authenticator confirmation | All old codes and devices become invalid |
| Generate new recovery codes | Password and current authenticator code | Replaces all codes while retaining the authenticator |

Completed changes invalidate earlier sessions. No recovery request creates a logged-in session. Wait for a fresh code before the next login. A password reset alone does not remove MFA. Store the codes in a private password manager. Without both an authenticator and recovery codes, users need supervised identity verification. There is no public override.

The server stores keyed digests of random recovery codes. Factor changes lock the account and recheck the session generation, approval, role, password binding and device set. Each account change is committed atomically. Setup keys and codes should never be shared in chat or support tickets.

## Monitoring and response

A new browser triggers an alert when a signed recognition cookie is absent or invalid. This 30-day cookie suppresses repeat alerts only. It grants no authentication or MFA exemption. Private browsing and clearing cookies can trigger an alert. A browser using a copied valid recognition cookie may not trigger it.

Three failed login or factor-management attempts within ten minutes trigger a warning, with duplicate failure alerts suppressed for ten minutes. Password changes, password resets, new authenticators, backup recovery and recovery code rotation also queue alerts. Celery drains the database outbox into local Mailpit. The UI does not send alerts directly.

Run `python scripts/migration/local_security_alerts.py` and enter a synthetic address to see recent delivery times and categories. This helper never prints message bodies or reset links. If a sign-in is unexpected, use a trusted device, reset the password, replace any compromised factor, review account grants and contact the administrator. Retain event history for investigation.

## Automated evidence

- 52 Django tests passed including cross-origin denial, proxy handling, stale challenges, backup replay, login throttles, alert retry, password changes, authorization and concurrent seat publication.
- 43 React tests passed and TypeScript passed. The original four-role browser run visited 38 tabs, confirmed Django cookie properties, exercised local AI and signed out.
- Email verification and password reset both returned HTTP 204. The offline shell rendered without cached Django responses, and authenticated courses returned after reconnection.
- The [security drill](../../scripts/migration/security_drill.cjs) enrolled a teacher, replaced the factor using a backup, rejected reuse, rotated administrator codes and confirmed login with the replacement. The drill checks security messages in Mailpit. No external providers were contacted. Use `python scripts/migration/admin_drill.py --security` with the Chrome dependencies in the [workflow](../../.github/workflows/foundation.yml).
- The encrypted [backup drill](../../scripts/migration/rehearsal.py) used 20,000 synthetic identity mappings and 100,000 enrolments. A wrong key was rejected. Candidate and rollback counts, digests and sequence values matched. Single-row drift triggered rollback. Clean recovery through HTTP verification took 8.58 seconds. The full exercise took 14.01 seconds. This bounded exercise uses an in-memory Fernet key and encrypted dump. No durable or off-site backup was created.
- Django's deployment check on a local staging configuration reported W005 and W021. Subdomain-wide HSTS and preload remain opt-in pending domain-owner validation. No TLS endpoint was deployed.

## Deployment requirements

1. Retain the production portal and mail guards until reviewed. Provision independent secrets using SECRET_KEY_FILE, DB_PASSWORD_FILE, CACHE_URL_FILE and BROKER_URL_FILE or equivalent runtime injection. Never configure both sources for the same secret. Restrict access to the database, encrypted volumes, backups and especially the django-otp device keys. Device keys are not separately encrypted at the application layer.
2. Configure real TLS, protected database and Redis links, a trusted edge that overwrites incoming forwarding headers, and ACADEX_PROXY_IPS containing only exact trusted proxy addresses. The local stack leaves this list empty. Shared proxy addresses can aggregate users under the same limit. Verify actual client attribution, shared campus network traffic and edge limits before rollout.
3. Validate external mail, delivery failure monitoring, account recovery procedures, identity transfer, physical Android and real push in approved staging. Establish dedicated monitoring, independent testing, incident response and retained encrypted backups with separate key custody. Existing Supabase seating policy, cross-department controls and concurrent publication remain release gates.
4. Keep AI services private. Both help routes enforce the same per-user budget of 40 requests per ten minutes. The tested route forwards the question alone to the fixed help service. The local model selects from public reference passages. It has no account-management or database-write tools. Monitor resource usage and abuse separately. These checks do not certify protection against all automated attacks.
