# Acadex student read benchmark

This is an isolated Django and PostgreSQL development test. It does not accept a target URL. All requests go to the private Compose service `edge` in the `acadexload` project. Only the test Grafana dashboard is published, on loopback port 13000.

## Concurrent users

The full-roster test needs the dedicated local fixture database and the generated .env.load.local. Run setup.py on first use only. Use the main project's current Docker images (docker compose build backend signin streams tests migrate worker security-mail metrics ai planner). From the repository root in PowerShell run

```powershell
$dc = @("compose","-p","acadexload","--env-file",".env.load.local","-f","compose.base.yaml","-f","compose.campus.yaml","-f","scripts/load/compose.yaml")
docker @dc up -d --no-build --wait
docker @dc up -d --no-deps --scale clients=8 clients
docker @dc run --rm --no-deps -T migrate sh -c 'python manage.py shell < /bench/seed.py'
python scripts/load/driver.py --pilot
python scripts/load/driver.py --roster
$sample = Get-ChildItem docs/performance/active-*.json | Sort-Object LastWriteTime -Descending | Select-Object -First 1
python scripts/load/active_report.py $sample.FullName
```

The pilot opens 2,000 streams. The full test uses eight client containers and opens 200 authenticated event streams per second across eight source IPs. Each client checks the initial refresh, requires further data within 35 seconds, and counts distinct notice recipients. After the ramp, eight cohorts each issue 20 student reads per second with at most eight reads in flight per cohort. Inspect statuses, final fresh counts, errors and received counts. Early termination or fewer than 40,000 validated responses is an incomplete run. No retries. Running driver.py without arguments instead samples reads throughout the ramp and hold, with one in-flight read per cohort and an 80 ms pause after each response. Those rates depend on server latency.

Session keys live only in the private test data store and client memory volume. Sessions expire after an hour. Run sequentially on a local development machine with sufficient resources. No production targets. The tests exclude sign-in, browser rendering, file transfers and database writes from dashboard actions. The notice pulse uses real Redis delivery with a content-free invalidation. Clients do not automatically fetch all notification contents on receipt.

The load project sets eight web, sign-in and stream workers in .env.load.local. The normal project defaults to two, two and one. Web and stream workers each have a six-connection PostgreSQL pool, and sign-in workers have two. Keep the total below the available PostgreSQL connection budget, allowing space for migrations, background jobs and monitoring. ACADEX_LOAD_CPUS controls the benchmark backend CPU quota. Prometheus CPU percentages count 100% per core. Report memory includes cache. The historical four-worker run preceded the bounded revalidation executor.

After saving the results, keep only historical Prometheus and Grafana running in the isolated project.

```powershell
docker @dc -f scripts/load/history.yaml up -d --no-deps --no-build prometheus
docker @dc stop clients worker backup backend metrics edge alertmanager ai planner mailpit broker cache postgres19
```

## Paced workload

* 40,000 students in 40 departments, with one teacher and four courses per department. Each student has four active enrolments, four published mark records and one notification. Seeded users have unusable passwords.
* The seed job creates temporary Django sessions directly in the test database. The load client reads their keys from a private in-memory volume. Client output contains aggregate timings and status counts only.
* Ten preflight reads precede the measured run. Each of the 40,000 distinct students then makes **one** authenticated read through NGINX and Django. The mix is 30% marks, 30% notifications, 20% enrolments and 20% session details. Every successful HTTP response must match the expected student or account and row count.
* Rates progress through 10, 25, 40 and 55 requests per second. The maximum is 24 in-flight requests. The client stops on an excessive error share or a sampled p95 over 3.5 seconds. It does not retry failures. The normal NGINX rate limit remains active.
* Migration 0007 installs the approved-profile actor index before either measurement window. The original historical report reflects a mid-run index trial. New runs compare early and late windows with the same index.
* The client measures request to response inclusive of reading and checking the body, excluding time waiting to issue the next request. Grafana plots server-side histogram estimates. A median of 500-request p95 values is a summary of windows, distinct from the exact full-run p95. Progress counters are based on requests submitted. The transition between windows is excluded.
* This measures staggered reads. It cannot establish maximum capacity, 40,000 simultaneous dashboards, login throughput, notification fan-out or a safe production size. Results depend on the host, timing, background activity and synthetic data distribution.

## Repeat on a fresh test project

From the repository root, first build the normal Acadex images, including `acadex-tests`, and complete the normal local setup. Python 3 and Docker Compose are required. The helper uses the local Grafana login for the separate dashboard and generates different database, session, Redis and encryption secrets. Keep all `.local` files private.

Run `python scripts/load/benchmark.py` once with a **fresh** `acadexload` project. The helper refuses to overwrite existing test containers, volumes or raw samples. It starts the services, installs temporary sessions, runs preflight checks and the timed comparison, generates the report and stops the client. Expect around 13 minutes of paced traffic plus startup. Follow the [test dashboard](http://127.0.0.1:13000/d/acadex-40k/acadex-40-000-student-visits). After the run the HTML and JSON reports under `docs/performance` work offline. The original dashboard at port 3000 is separate.

After a completed run, `python scripts/load/freeze.py` fixes the dashboard to the recorded interval and stops the extra services except the test Grafana and its historical Prometheus store. The offline HTML and JSON are independent of Grafana retention.

To stop just the test stack and keep its named volumes, use this command from the repository root.

```powershell
docker compose -p acadexload --env-file .env.load.local -f compose.base.yaml -f compose.campus.yaml -f scripts/load/compose.yaml --profile load down
```

For another baseline run, archive the two raw logs (`scripts/load/results.local` and `scripts/load/database.local`) and use a fresh disposable project on a clean test host. Existing test volumes include the trial index and previous counters.

## Extended campus workloads

Use only the synthetic acadexload project. The test API stays on the private Docker network. Synthetic emails must all end in @load.invalid. Start the eight clients as above. Use a fresh roster without previous coursework for a complete write exercise. The website, regular database, and real credentials are not test inputs.

1. Run the normal seed step and a full-roster read baseline before writing any extra assignments or notifications. The historical notification-count check expects one seeded message.
2. Run `python scripts/load/scenario.py login` with other benchmark sessions closed. The controller creates one temporary random password for the isolated student population, performs one valid attempt per student and disables their passwords in a finally block. It never prints the password. If the controller is forcibly terminated, run the disable fixture immediately with `docker @dc run --rm --no-deps -T -e FIXTURE=disable migrate sh -c 'python manage.py shell < /bench/fixtures.py'`. The benchmark releases 40,000 logical arrivals together and bounds HTTP concurrency to four per source across eight clients. Both NGINX and Django throttles remain enabled. Each change of password invalidates prior sessions.
3. Rerun the seed step for fresh one-hour sessions, then run `python scripts/load/driver.py --soak` in a dedicated terminal. On Windows, optional `--keep-awake` requests system wakefulness until the controller exits. It leaves display sleep enabled. This exercise ramps for 200 seconds, then holds for 7,210 seconds with ongoing session reads. It prepares fresh test sessions before the two turnover waves. Each client opens a replacement before closing an old stream for the same user. A sample gap above 15 seconds disqualifies the full duration measurement.
4. In a second terminal run `python scripts/load/scenario.py staff` to prepare 40 teacher and HOD pairs. Their synthetic staff sessions include a test MFA device. This tests authorization after login. Run `python scripts/load/scenario.py pilot` once for eight sample assignments. After all 40,000 streams are open, run each command below. Allow sufficient time for the Celery scheduler and check for 40 published rolls before reading grades.

```powershell
python scripts/load/scenario.py result
python scripts/load/scenario.py check
python scripts/load/scenario.py attendance
python scripts/load/scenario.py check
python scripts/load/scenario.py upload --after-pilot
python scripts/load/scenario.py files
python scripts/load/scenario.py check
python scripts/load/scenario.py verify
```

The attendance scenario submits 25 rows per request across 40 teachers. Each assignment is a 4 KiB text document tied to a unique student ID. A separate operation attaches it to the class assignment. The files check verifies the encrypted round trip and student ownership. No filenames, cookies, private grades or account identifiers are saved in reports. Use a fresh staff fixture before a second result cycle. Pass `--repeat` to both result and verify to test a changed score. Recheck the published count and revised count. Sessions expire after one hour, so refresh staff fixtures when required.

Each scenario writes aggregate JSON under docs/performance. Compare HTTP status counts and database checks with the expected roster before accepting a run. Use active_report.py on a completed active JSON file to install its Grafana panels. The --optimized option preserves earlier read comparisons. The endurance report uses its own dashboard. Stop extra services with the history commands above after measurements finish.

## Authenticated PDF workload

Use the dedicated synthetic campus only. Start the isolated stack and eight client containers as above. The PDF trial requires the existing 40,000-student fixture with unusable passwords. Run this with other login and session tests stopped. Allow ample disk space for the 5.94 GB PDF payload plus PostgreSQL storage, WAL and backups.

- The included assignment.pdf is ready to use. To regenerate and inspect it, install reportlab 5.2.0, Pillow 13.0.0, pikepdf 10.18.6 and pypdfium2 5.16.0 in a separate environment and run scripts/load/assignment_pdf.py.
- Run python scripts/load/pdfcontroller.py --pilot, then python scripts/load/pdfcontroller.py for the full run. Optional --keep-awake requests Windows idle-sleep prevention for this process. Each run creates new synthetic tasks. The controller grants a temporary random test password to the isolated cohort and disables it in a finally block. In case of forced termination, immediately run the disable fixture described above and then the pdfcleanup fixture using the same command with FIXTURE=pdfcleanup.
- The isolated integration runner uses Django's test client with independent synthetic device addresses within the test process. It performs valid sign-ins through the real Django login view with CSRF checks and writes issued session cookies to a private in-memory volume. Network clients only use these sessions for the fixed local assignment endpoint and authorized file reads. The PDF overlay is used only for that runner. Keep session files out of logs.
- Run python scripts/load/pdf_report.py followed by the completed full-size PDF JSON report path to publish the measured dashboard before freezing the stack. The separate scenario.py login test measures ingress throttling. Do not compare its offered arrival count with successful Django test-client sign-ins.

## Scanned assignment benchmark

Start the isolated synthetic roster and eight clients as above. Keep other synthetic credential workloads stopped. The test temporarily enables fixture passwords and uses the same login and cleanup procedure as the full PDF run. Use the PDF environment described above for generation.

1. Run `python scripts/load/scanned_pdf.py` to generate exact 1, 5, 10, 15 and 20 MiB grayscale PDFs in the ignored scans.local directory. Inspect the generated page previews. Each page is a full raster with no text layer. A small amount of PDF whitespace makes the boundary checks exact.
2. Run `python scripts/load/scan_test.py`. The harness signs in 401 independent Django test clients. It submits 80 documents per size through NGINX and compares owner downloads against the personalized source bytes. Each client container processes one upload or download at a time. The last client attempts 20 MiB plus one byte and must receive HTTP 400.
3. Run `python scripts/load/scan_dashboard.py docs/performance/scans-<start>.json` with the path printed by the controller. This generates the versioned benchmark summary and the file-provisioned dashboard in deploy/monitoring. Main Grafana displays fixed observations. No live requests go to the test database from the main project.
4. Use the history commands above to stop the additional load services. If interrupted, follow the synthetic credential cleanup steps in the authenticated PDF section.

## Read capacity and query plans

See [measured results](../../docs/performance/capacity-review.md). Start the isolated project and eight clients and generate synthetic sessions as above. The faculty workload needs the populated Load exercise fixture with one 4 KiB submission per student from the upload scenario. Keep the dataset fixed during tests. Run these from the repo root with the PowerShell $dc arguments defined above.

```powershell
docker @dc run --rm --no-deps -T -e FIXTURE=staff migrate sh -c 'python manage.py shell < /bench/fixtures.py'
docker @dc run --rm --no-deps -T migrate sh -c 'python manage.py shell < /bench/counts.py'
python scripts/load/capacity.py student
python scripts/load/capacity.py steady
python scripts/load/capacity.py teacher
docker @dc run --rm --no-deps -T migrate sh -c 'python manage.py shell < /bench/queue_plans.py'
```

The student ramp targets 80, 200, 320 and 400 requests per second. The steady run targets 400/s for 100 seconds. Each client has at most twelve active HTTP requests. The teacher run uses five threads per client. It validates 50-row pages across all 40 classes, checks 40,000 distinct links within class rosters and records storage timing for authorized files. No requests are retried. Inspect each JSON status count and require successful exit before using the result. Regenerate sessions after a restart or expiration.

## Sign-in and dashboard retest

See [capacity and security retest](../../docs/performance/capacity-retest.md). Use the isolated fixtures only. Start the eight clients and seed the test roster as described above. The network sign-in scenario enables a temporary synthetic login, sends each test account once to the fixed private gateway, and disables the credentials in a finally block. If a system interruption prevents cleanup, run the disable fixture before reusing the test database. The paced test takes roughly 34 minutes.

```powershell
python scripts/load/scenario.py login --keep-awake
python scripts/load/scenario.py login --paced --keep-awake
docker @dc run --rm --no-deps -T migrate sh -c 'python manage.py shell < /bench/seed.py'
docker @dc run --rm --no-deps -T migrate sh -c 'python manage.py shell < /bench/counts.py'
python scripts/load/capacity.py steady
```

The paced trial targets 20 normal arrivals per second. Keep all edge and application limits enabled. The follow-up read test uses fresh synthetic sessions because temporary credentials are disabled at completion. Record host utilization before and after the run. Co-located CPU-intensive workloads can dominate measured latency. Keep the previous measurements when repeating a trial.

For an interrupted synthetic credential run, check the project and roster first and use the isolated cleanup command.

```powershell
docker @dc run --rm --no-deps -T -e FIXTURE=disable migrate sh -c 'python manage.py shell < /bench/fixtures.py'
```
