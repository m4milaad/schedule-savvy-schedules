# Acadex capacity and database review

The isolated acadexload project used synthetic records, eight HTTP clients on the Docker network, Django with eight workers (8 CPU, 3 GiB) and PostgreSQL (4 CPU, 2 GiB). No main data was used. The tests exercised authenticated requests through NGINX with existing sessions. They exclude browser rendering and interactive login. Each student made one request per run. The teacher tests used 40 faculty accounts. Times are milliseconds. p95 denotes the time within which 95% of requests finished.

## Student dashboards

[The initial ramp](capacity-student-1798054975.json) returned 40,000 correct responses. Each response was checked against the intended account and expected count, including a snapshot of current notification totals. The original harness expected only one notification per user, which was outdated after previous workload tests.

| Target requests/s | Completed | Observed requests/s | Median | p95 | p99 |
|---:|---:|---:|---:|---:|---:|
| 80 | 4,000 | 80.10 | 30.76 | 56.57 | 68.14 |
| 200 | 8,000 | 199.99 | 21.93 | 41.89 | 56.31 |
| 320 | 12,000 | 320.02 | 17.42 | 34.99 | 48.87 |
| 400 | 16,000 | 399.88 | 14.94 | 28.34 | 36.53 |

Stage order, cache warming, host frequency changes and competing workloads can affect timing. Lower latency at the end does not establish that higher traffic improves performance. 400/s was the highest offered rate. It leaves room below the existing per-source traffic policy. A short [sample at that rate](capacity-student-1798054975.resources.json) measured Django at 4.31 cores and PostgreSQL at 0.82.

The [100-second sustained trial](capacity-steady-1798094223.json) after the migrations completed 40,000 of 40,000 reads at 399.96/s. Median 12.84 ms, p95 23.92 ms, p99 34.72 ms, maximum 315.39 ms. Marks were slowest at p95 27.36 ms, followed by courses 24.19 ms, notifications 20.52 ms and session 16.64 ms. Docker restarted during an earlier attempt. That incomplete attempt is excluded.

[Prometheus samples](capacity-steady-1798094223.resources.json) from seconds 36 to 96 at 15-second intervals used 35-second CPU rates. Django averaged 3.66 cores and 524 MiB. PostgreSQL averaged 0.76 cores and 856 MiB. The gateway averaged 0.15 cores and Redis cache 0.01. Neither the Django nor database CPU allocation was exhausted. These metrics do not establish the maximum supported load.

## Faculty workload

Each trial warmed up with 40 full lists, measured another 160 lists of 1,000 submissions each at 16 requests/s, then opened 600 encrypted 4 KiB attachments at 64/s. The client checked list cardinality, no missing students, response sizes and membership of the student ID embedded in each file. It did not measure preview rendering, large downloads or full byte comparisons. All recorded trials below passed.

| Trial | List median | List p95 | File median | File p95 | File p99 |
|---|---:|---:|---:|---:|---:|
| [Baseline](capacity-teacher-1798054932.json) | 264.13 | 371.46 | 69.08 | 496.51 | 995.94 |
| [After backend restart](capacity-teacher-1798055256.json) | 150.32 | 282.02 | 43.77 | 810.85 | 1,608.44 |
| [Repeat 1](capacity-teacher-1798055304.json) | 132.31 | 246.07 | 45.82 | 69.46 | 117.19 |
| [Repeat 2](capacity-teacher-1798055342.json) | 143.86 | 297.05 | 45.93 | 66.16 | 72.34 |
| [Final after Docker restart](capacity-teacher-1798094330.json) | 135.17 | 315.08 | 41.56 | 209.48 | 1,160.43 |

The optimized scope retains current teaching, active enrollment and department restrictions. An enrollment subquery avoids generating duplicate student rows. Missing students are checked against the specific taught course instead of repeating the entire roster query. A hash index supports exact file URL lookups on 130,317 submissions. The missing URL probe went from a sequential scan of 2,934 buffers to two index buffers. The new index used 4,112 KiB. PostgreSQL statement statistics for the two 600-call authorization samples gave mean execution times of 29.984 and 0.211 ms. The missing-student query averaged 98.46 then 9.14 ms across the first 200 calls of each version.

The index and membership changes were tested together. Faster SQL did not eliminate occasional slow downloads. Trace response time separately for Django, gateway and object storage before sizing storage replicas. The next list optimization to test is server-side pagination with stable ordering and a separate total count, retaining access checks for every page.

## Security alerts and inbox

The synthetic workload accumulated 90,042 pending security alerts. The busiest inbox contained 4,030 notifications. Thirty measured EXPLAIN ANALYZE runs per query followed a warmup. Each row-lock test used a rolled-back transaction with no mail delivery. The running worker reduced the pending count to 90,017 between tests.

| Selection | Median before | Median after | p95 before | p95 after | Shared blocks before / after |
|---|---:|---:|---:|---:|---:|
| Next pending security alert | 87.935 | 0.065 | 101.940 | 0.320 | 8,066 / 8 |
| Most recent 50 notifications | 1.144 | 0.022 | 1.454 | 0.027 | 1,029 / 53 |

A partial index orders pending alerts by creation time. A second index orders each user's notifications by descending creation time and ascending ID. These measurements exclude SMTP. The scheduler processes up to 25 security alerts per 30 seconds, or 50 per minute. A backlog of 90,000 would take about 30 hours at that rate without arrivals or failures. This was synthetic backlog. Measure the oldest pending alert, split security mail from general notifications, prioritize account recovery and provision bounded workers according to the mail provider's verified delivery quota. Do not increase the send rate blindly. The current secure-mode mail transport still needs provisioning.

## Rollout and scope

Only the isolated database received the migrations. Apply campus 0011 and 0012 and identity 0004 with the normal Compose migration service on the next deployment. All three use concurrent index creation. Monitor build time, disk space and index write overhead during the next write-heavy trial. Django migration consistency, OpenAPI validation and 75 automated tests passed in the isolated environment.

The tests did not establish maximum concurrency or investigate every service. Prior evidence on [shared-IP sign-ins](pdf-results.md) and [scanned PDF uploads](seaweed-1798051260.md) remains separate. Shared campus egress still needs a sign-in strategy such as institutional SSO with per-account and network abuse controls. Test that flow on a representative campus network before making any authentication policy changes.

