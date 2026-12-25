# Django compute, 25 December 2026

Measured in `acadexload` with 40,000 synthetic students on the same laptop and day. One reading is one marks, course, notification or session request.

## What changed

* Reads run on gunicorn instead of Uvicorn. Uvicorn started a new thread for every Django request. The Django code itself needs only 2.5–5 ms per read.
* Live updates (`/api/v1/portal/events/`) have their own `streams` service, because each open page holds a connection.
* Argon2id uses 19 MiB, two passes and one thread, the OWASP minimum, instead of Django's 100 MiB and eight threads. A stolen password table is cheaper to attack than before. Existing hashes are replaced at the next sign-in.
* The normal project starts two web, two sign-in and one stream worker. It used to start eight and eight.

## Results

| | Before | After |
|---|---:|---:|
| Web CPU per read at 400/s, three alternating runs | 9.3–11.0 ms | 6.0–7.5 ms |
| p95 at 400/s, same runs | 39–62 ms | 14–32 ms |
| CPU for one password check | 151 ms | 25 ms |
| CPU for one complete sign-in | about 260 ms (earlier trial) | 39 ms |
| Memory of the web, sign-in and stream services when idle | 1,080 MiB | 376 MiB |
| Idle CPU of those services | 0.11 cores | 0.13 cores |

The full 40,000-read run after the change used [7.25 ms per read, p95 19 ms](capacity-steady-1798217375.json). The full run before it used [17.1 ms, p95 413 ms](capacity-steady-1798216356.json). That earlier run was slower than the shorter repeats, so background load on the host probably inflated it. Use the table for the comparison.

## Limit of the default size

| Target reads/s | Achieved | p95 | Web cores |
|---:|---:|---:|---:|
| 50 | 50 | 36 ms | 0.40 |
| 100 | 100 | 37 ms | 0.79 |
| 200 | 200 | 39 ms | 1.54 |
| 300 | 266 | 639 ms | 2.54 |

Set `ACADEX_WEB_WORKERS`, `ACADEX_SIGNIN_WORKERS` and `ACADEX_STREAM_WORKERS` in `.env.m2.local` for a larger server. The load project sets all three to eight. Forty thousand open live-update streams were not repeated after this change.
