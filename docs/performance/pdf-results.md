# Acadex login and assignment PDF trial

All measurements are from the isolated local Docker project with synthetic students. These are controlled capacity measurements for the workloads described below. The campus API is restricted to development and test environments.

## Login capacity at shared network addresses

Each burst released 40,000 logical sign-in attempts from eight client containers through NGINX, with up to 32 HTTP requests in flight. All used valid temporary fixture credentials. The security policy permits 60 attempts per source per ten minutes. There were no retries.

| Run | Signed in | HTTP 429 | Median success | p95 success |
|---|---:|---:|---:|---:|
| [Prior configuration](login-1798029482.json) | 480 | 39,520 | 2,161 ms | 3,081 ms |
| [Two hash slots per worker](login-1798044467.json) | 471 | 39,529 | 1,278 ms | 4,025 ms |
| [One slot per worker](login-1798046639.json) | 480 | 39,520 | 693 ms | 3,684 ms |

The selected configuration permits one active password hash per Django process, with up to eight seconds of queueing. It lowers concurrent Argon2 memory use and reached the shared-IP allowance. Compared with the prior configuration, median successful login latency fell 68% and p95 increased 20%. These measurements include local host variability. The test did not establish 40,000 simultaneous successful internet logins. Shared campus networks will still face IP throttling.

## Full login, upload and readback

The [measured run](pdf-1798044554.json) used eight Django integration processes, each handling one login at a time, with a distinct in-memory test client per student. Each login used the CSRF endpoint, the application login view, normal password hashing, account checks and a fresh session. This phase excluded NGINX. No network client supplied a forwarded IP. The separate shared-IP tests covered ingress.

Every group of 5,000 issued sessions was then used by the eight network clients to POST genuine multipart PDFs to NGINX and GET the saved documents. The clients allowed at most 64 simultaneous file operations. The login runner continued with the next cohort during transfers. The full test ran before the final semaphore change. The integration workers only issued one login at a time, so the second slot was unused in that phase.

| Phase | Successful | Median | p95 | p99 |
|---|---:|---:|---:|---:|
| Django login including CSRF fetch | 40,000 | 396 ms | 528 ms | 609 ms |
| PDF upload and submission | 40,000 | 470 ms | 868 ms | 1,088 ms |
| Owner download and byte match | 40,000 | 207 ms | 564 ms | 749 ms |

The [assignment](../../scripts/load/assignment.pdf) was a 148,380-byte, two-page physics lab with a heat map and graph. The test personalized the student number on both pages. The same layout and file size were used throughout. Uploaded bytes totaled 5,935,200,000. The overall run took 34 minutes and 14 seconds. During 483 seconds of active transfer windows, clients averaged 82.8 completed submission/readback pairs per second.

PostgreSQL confirmed 40,000 unique students and files across 40 departments. The main trial and eight-file pilot all used encrypted storage. Each main download matched the original bytes. The trial does not cover arbitrary document complexity, larger scanned files, staff MFA performance or browser rendering. Structural PDF checks are not a malware scanner.

[Grafana dashboard](http://127.0.0.1:13000/d/acadex-pdf/acadex-student-logins-and-pdf-submissions) · [Reproduction guide](../../scripts/load/README.md)
