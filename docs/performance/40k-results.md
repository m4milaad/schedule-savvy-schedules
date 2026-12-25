# Acadex capacity measurements

The isolated local Docker project used PostgreSQL, Redis, NGINX and eight Django workers with six database connections per worker. Eight client containers simulated 40,000 distinct students. The tests used authenticated HTTP and server-sent events, excluding browser rendering. They did not issue 40,000 simultaneous database queries. All figures are measurements on this development host.

## Identical read workload

| Measure | [Original](active-1798028019.json) | [Batched session checks](active-1798028788.json) |
|---|---:|---:|
| Concurrent student streams | 40,000 | 40,000 |
| Correct account and row-count reads | 40,000 | 40,000 |
| Read rate during steady interval | 160.18/s | 159.99/s |
| Average Django CPU during steady interval | 6.01 cores | 3.17 cores |
| Average PostgreSQL CPU during steady interval | 1.00 cores | 0.52 cores |
| API p50 | 41.53 ms | 34.04 ms |
| API p95 | 267.16 ms | 74.69 ms |
| API p99 | 443.67 ms | 125.89 ms |
| Slowest API read | 5,622.85 ms | 876.12 ms |
| Initial stream connection p95 | 29.7 ms | 39.2 ms |

Using the same elapsed interval from 270 to 450 seconds, one-minute CPU rates sampled every 15 seconds fell 47.3% for Django. Successful API read p95 across the entire roster fell 72.0%. The initial stream connection p95 increased. The mix included marks, notifications, courses and session reads. The student authorization checks now batch current session, account, grant and profile validation. New connections still pass through Django middleware.

## Authentication and coursework

- [Shared-IP sign-ins](login-1798029482.json) released 40,000 valid synthetic login attempts together with eight clients and at most 32 requests in flight. The [first trial](login-1798029294.json) counted the proxy as one source. After configuring exact Compose proxy recognition, 480 succeeded and 39,520 received HTTP 429. Each source reached the 60-sign-in limit. Accepted login p95 was 3.08 seconds. This does not measure 40,000 successful sign-ins. Temporary passwords were disabled. Other scenarios used seeded authenticated sessions.
- [Attendance](attendance-1798029813.json) recorded 40,000 students in 1,600 transactional batches of 25. All succeeded in 22 seconds with batch p95 of 896 ms. [Database counts](check-1798029838.json) confirmed 40,000 unique students and 40,000 attendance notifications.
- The first scheduled release exposed an unauthorized course lock. A transaction-scoped advisory lock fixed serialization without extra database grants. The worker retried and published all rolls. In the [clean second release](result-1798032998.json), 40 teachers submitted 1,000 scores each and 40 synthetic HOD sessions approved them. [Before release](check-1798033002.json), no revised scores were published. [After release](check-1798033109.json), all 40,000 revised scores were present. Publication started 9.16 seconds after the deadline and finished at 38.50 seconds. [Student verification](verify-1798033128.json) confirmed each student's four records and revised grade with p95 of 44.5 ms.
- [Eight pilot files](pilot-1798029566.json) and [39,992 main files](upload-1798029907.json) each used a 4 KiB text document and separate submission operation. All succeeded. Main client p95 was 386 ms for uploads and 408 ms for submissions. [All 40,000 encrypted files](files-1798032951.json) matched the expected owner and exact original bytes. A host interruption during this phase makes wall-clock throughput unreliable. Large PDFs and real browser uploads were outside the workload.

## Endurance

The [first attempt](active-1798029548.json) had a 2,381-second sample gap and failed session turnover. The [fresh run](active-1798033169.json) kept 40,000 users active for 7,205 seconds with a maximum sample gap of six seconds. Each student opened three streams over the run, replacing the previous stream twice with a fresh one-hour synthetic session. The measurements tracked distinct students throughout. All 40,000 received the test notice and all 202,120 paced session reads succeeded. Read p95 was 21.98 ms and p99 was 46.27 ms. The endurance phase did not sustain the full write workload for two hours.

Django container memory including cache averaged 1,606 MiB before the first turnover and 1,786 MiB after it. After the second turnover it averaged 1,797 MiB and remained near that level over the final interval. Peak memory was 1,809 MiB. No PostgreSQL lock waits were observed in the sampled telemetry.

[Read comparison dashboard](http://127.0.0.1:13000/d/acadex-batched/acadex-batched-session-checks) · [Endurance dashboard](http://127.0.0.1:13000/d/acadex-soak/acadex-two-hour-endurance) · [Reproduction instructions](../../scripts/load/README.md)

The [reference project's Redis stream](https://github.com/Cododev-Technology/weer/blob/1m-rps/packages/server/src/redis/views-stream.ts) buffers page-view analytics. Acadex keeps attendance, grades and in-app alerts in durable PostgreSQL transactions and publishes content-free dashboard invalidations after commit. The reference video's request rate is not an Acadex benchmark.
