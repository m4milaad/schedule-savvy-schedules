# Acadex local migration preview

Run these commands from the repository root with Docker Compose and Python 3 installed.

```sh
python deploy/setup.py
docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal up -d --build --wait
docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal exec api python manage.py create_demo
```

Open [Acadex](http://127.0.0.1:8088). The last command prints random passwords for newly created admin, teacher and student accounts. It skips existing usernames. To reset one locally, run `docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal exec api python manage.py changepassword admin`. Keep the ignored .env.compose.local with the database volume. Setup never overwrites it. Set ACADEX_PORT in that file to change the host port.

Sign in as admin and add a future exam for Computer Science. Try adding another exam with overlapping times in the same room or for the same department and semester. Both should be rejected. Adjacent times are allowed. Sign in as student to see the Computer Science schedule. Search for “conflicts” to check FastAPI.

## Service boundaries

```mermaid
flowchart LR
    Browser --> Web[React and Nginx]
    Web -->|/api/| API[Django REST Framework]
    API --> DB[(PostgreSQL and pgvector)]
    API --> Redis
    API -->|query only| AI[FastAPI]
```

Only Nginx publishes a port, bound to loopback. Django owns the academic records and database sessions. Redis holds throttle counters and a 60-second admin department directory cache. FastAPI has a separate internal network and searches deploy/help.json with BM25. This preview does not load an LLM, use embeddings or access private records. The vector extension is installed on first database initialization.

The web image sets VITE_ACADEX_BACKEND=django. Keep this unset for the existing Supabase build. Use a separate origin to avoid previously installed service workers.

| Endpoint | Access and behavior |
| --- | --- |
| GET /api/health/ | Checks PostgreSQL and Redis connectivity |
| GET /api/session/ | Returns csrf and the current profile or null |
| POST /api/login/ | Accepts username and password. Refresh session after login to get the rotated CSRF token |
| POST /api/logout/ | Ends the current session |
| GET /api/departments/ | Returns the caller’s department, or all departments for admins |
| GET /api/exams/ | Current and future exams across semesters in visible departments |
| POST /api/exams/ | Admin only. Supply department UUID, subject, semester, room, start and end in ISO 8601. Conflict returns HTTP 409 |
| POST /api/search/ | Signed-in users can send a query of 2–600 characters |

Send cookies and X-CSRFToken on every POST. The browser converts local date and time inputs to UTC.

## Checks and shutdown

```sh
docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal exec api python manage.py test academics
docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal exec api python manage.py makemigrations --check --dry-run
docker compose -f compose.preview.yaml --env-file .env.compose.local --profile portal down
```

The named PostgreSQL volume persists across shutdown. The original deployment and its records remain separate. Return to the existing app with the original Vite environment and npm run dev.

## Before switching over

This is a local development environment with HTTP and a database owner account. Keep real student data out of it. Next, map legacy user and profile IDs, roles, schools, departments and approvals against a sanitized export. Rehearse an idempotent import, compare counts and relationships, and test account recovery before moving users. The current schema covers a subset of those fields.

Remaining work includes seating, automated scheduling, attendance, assignments, files, notifications, Android integration, private document retrieval and the other Supabase-backed workflows. Before a public rollout, use least-privilege credentials, TLS, secure cookies, administrator MFA, audit logs, staging CI, monitoring, tested off-site restore and rollback, and measured load tests. No cloud resources are provisioned by this stack.
