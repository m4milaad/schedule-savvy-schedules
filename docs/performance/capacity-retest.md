# Acadex bottleneck retest

The isolated acadexload stack used eight client containers, eight Django workers with eight allocated CPU cores and 3 GiB, and a four-core PostgreSQL service. This is a single-machine development test, excluding public-network conditions, browser rendering, institutional MFA and external email delivery. All final measurements below used the gateway, session and scope checks. Only the login tests submitted passwords. The read tests used pre-established sessions. No automated retries.

## Sign-in and alert delivery

| 40,000 synthetic accounts | Signed in | HTTP 429 | Successful p50 | Successful p95 |
|---|---:|---:|---:|---:|
| [Previous burst](login-1798029482.json) | 480 | 39,520 | 2,161 ms | 3,081 ms |
| [Shared backend burst](login-1798096065.json) | 3,200 | 36,800 | 498 ms | 4,011 ms |
| [Shared backend paced](login-1798096232.json) | 40,000 | 0 | 186 ms | 346 ms |
| [Isolated sign-in burst](login-1798098738.json) | 10,953 | 29,047 | 476 ms | 4,929 ms |
| [Isolated sign-in paced](login-1798099292.json) | 40,000 | 0 | 119 ms | 303 ms |

The isolated sign-in pool uses the same Django application, authentication policy and PostgreSQL sessions with eight Gunicorn workers on a separate CPU quota. NGINX forwards only the login path to that service. Worker rotation is staggered and the service has no assignment or archive credentials. The added pool costs memory even at idle. Combined CPU quotas can exceed the old single-container quota. [Isolated paced run samples](login-1798099292.resources.json) averaged 5.25 cores and 616 MiB for sign-in plus 0.08 cores and 697 MiB for the dashboard service. The isolated burst took 526.66 seconds. More accepted requests over a longer interval do not prove a higher arrival capacity. The isolated paced run took 2,015.78 seconds with p99 426 ms and a worst request of 7.93 seconds. All 40,000 distinct sign-ins were confirmed in PostgreSQL. The pending queue was empty after cleanup.

The original and shared-backend burst tests made 40,000 requests with at most 32 in flight. Elapsed time changed from 37.83 to 140.87 seconds as fewer requests were rejected immediately. The shared-backend paced trial used 20 arrivals/s across eight sources, ran for 2,004 seconds and verified response status and session cookie issuance. The database showed 40,000 distinct successful subjects. All temporary passwords were disabled. No claim of 40,000 simultaneous successful logins is supported.

Shared-address admission now reserves one slot before validation and returns only the successful request's slot in its original window after authentication, including any required MFA. The 60-failure/in-flight budget, account limits, progressive cooldowns, CSRF, NGINX limits and Argon2 checks remain. The browser displays a retry countdown without resending passwords. [Paced login resource samples](login-1798096232.resources.json) averaged 6.42 Django cores and 883 MiB. The gateway still throttles a synchronized rush. Additional capacity requires separate sign-in capacity testing and an approved identity provider for campus SSO.

A dedicated two-process Celery queue processes up to two groups of 100 alerts every five seconds. Account recovery remains separate. Pending alerts fell from 84,692 at epoch 1798094957 to 73,892 at 1798095227 with no increase in the 193,065 security event records during that interval. That measured 40/s, compared with the previous scheduled ceiling of 25 per 30 seconds. By epoch 1798098252 the backlog reached zero and the audit table held 279,465 records including logins and unfamiliar-browser events. These are database queue completions using local Mailpit, which retains only the latest 500 messages. They do not prove external inbox delivery. Monitoring now uses the oldest pending alert's age.

## Teacher review

| Measurement | [Earlier post-restart run](capacity-teacher-1798094330.json) | [Final post-restart run](capacity-teacher-1798095683.json) |
|---|---:|---:|
| Review response size in rows | 1,000 | 50 |
| List p95 after warmup | 315.08 ms | 107.29 ms |
| File p95 | 209.48 ms | 65.92 ms |
| File p99 | 1,160.43 ms | 78.09 ms |

The UI now requests 50 records and full counts by filter. The page improvement applies to opening the list. Reading all pages requires 20 requests per class. 800 page requests covered 40 classes of 1,000 with no missing or duplicate links within any class and p95 108.22 ms. There were also 200 first-page reads and 600 authorized 4 KiB downloads. The storage/decryption p99 was 944.62 ms [before SDK warmup](capacity-teacher-1798095119.json) and 9.06 ms after it. A [repeat](capacity-teacher-1798095263.json) recorded 9.40 ms. These were small attachments. The [prior 1–20 MiB PDF upload trial](seaweed-1798051260.md) was not repeated in this read/login comparison.

## Student dashboard reads

| Target/s | [Previous ramp p95](capacity-student-1798054975.json) | [Final ramp p95](capacity-student-1798095858.json) |
|---:|---:|---:|
| 80 | 56.57 ms | 47.17 ms |
| 200 | 41.89 ms | 39.19 ms |
| 320 | 34.99 ms | 31.40 ms |
| 400 | 28.34 ms | 26.77 ms |

Each ramp comprised 40,000 correct account and row-count responses. The following sustained trials each made 40,000 requests over about 100 seconds. Each student made one marks, courses, session or notification read.

| Sustained run | Requests/s | p95 | p99 | Average Django cores |
|---|---:|---:|---:|---:|
| [Earlier baseline](capacity-steady-1798094223.json) | 399.96 | 23.92 ms | 34.72 ms | 3.66 |
| [Final with security queue draining](capacity-steady-1798095751.json) | 399.97 | 27.84 ms | 37.73 ms | 3.87 |
| [After login, shared backend](capacity-steady-1798098268.json) | 399.91 | 391.05 ms | 498.66 ms | 7.17 |
| [Immediate repeat](capacity-steady-1798098408.json) | 397.57 | 421.26 ms | 538.67 ms | 7.78 |
| [After Django restart](capacity-steady-1798098538.json) | 399.94 | 32.70 ms | 54.59 ms | 4.54 |
| [After isolated login, shared host under contention](capacity-steady-1798101326.json) | 243.86 | 864.72 ms | 1,128.22 ms | 7.18 |

In the immediate repeat Django hit CPU throttling in 797 of 1,080 scheduling periods. The post-restart result did not establish causality. During the final post-login trial other Python process groups started on the same Windows host. A subsequent host counter showed 24 processes using about 19.15 logical cores out of 20 even with benchmark traffic stopped. No other processes were changed. Plan dedicated capacity for production, monitor CPU pressure on the host and avoid co-scheduling CPU-intensive jobs. Separate application processes are still subject to the same physical limits. A follow-up wait for 36 host samples failed to find two consecutive quiet samples. No clean post-login comparison on the isolated pool was possible. The 400/s target remains unproven under competing CPU load.

[Baseline](capacity-steady-1798094223.resources.json), [busy](capacity-steady-1798095751.resources.json) and [first post-login](capacity-steady-1798098268.resources.json) resource samples use 35-second CPU rates at 15-second intervals. Timing varies with host conditions and background work. These trials do not isolate any individual change's CPU effect. The profile query now checks grants in a single live join, course scopes are constructed only when required and public projection field definitions are cached. No session decisions, grants or decrypted files are cached.

## Deployment and outstanding work

The changes are in the working tree on codex/acadex-django-compose. Tests ran only in acadexload. The main project needs the updated images and normal Compose migrations before use. The signin and security-mail services run alongside the original Celery worker. Existing snapshots now undergo checksum verification with guarded repair. [Recovery and offline export](../assignment-storage.md) require separately retained keys. There is no independent storage host or configured institutional identity provider, so multi-host failover, off-site replication and SSO remain unverified and unavailable.

Backend regression suite 79 passed. Frontend suite 48 passed. TypeScript, Compose validation and Prometheus alert rules passed. [Reproduction instructions](../../scripts/load/README.md).

