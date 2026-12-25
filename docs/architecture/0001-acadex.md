# ADR 0001 · Acadex application architecture

**Accepted** for the migration. Applies to new work in the versioned Django stack. Supabase and Vercel remain the active production systems pending separate cutover approval.

## Decision

Keep the academic core in one Django application with PostgreSQL transactions. Run FastAPI inference independently. Run asynchronous jobs from the same versioned application code as Django. This keeps approvals and academic records consistent while allowing inference and jobs to scale separately.

~~~mermaid
flowchart LR
  Clients[React and Android after cutover] --> API[Django REST v1]
  API --> DB[(PostgreSQL 19 development)]
  API --> Cache[(Redis cache)]
  API -. scoped requests .-> AI[FastAPI inference]
  Beat[Scheduler] --> Broker[(Redis broker)]
  Broker --> Worker[Celery]
  Worker --> DB
  Worker --> Mail[Local test mailbox]
~~~

Dotted AI traffic and client cutover are target integrations. The existing FastAPI service remains separate. Do not send raw student records to inference or give inference authority over permissions, publication or grades.

## Ownership and dependency rules

* Accounts owns UUIDs, profiles, grants, department relationships and resolution of approved identities. Identity coordinates registration, authentication and reviewed account linking within that boundary.
* Examinations owns schedule projections. Preserve existing composite keys and scheduling rules. Any change in those rules requires a documented difference and explicit approval.
* Keep courses, attendance, students, teachers, library and seating in the core. Introduce a separate module when migrating each capability. Keep cross-module queries explicit and route mutations through the owning service.
* Foundation assembles settings, routing, shared access checks, errors and schema. Put input parsing in HTTP adapters. Keep business decisions in application services and put infrastructure operations behind focused functions. Keep Django ORM transactions where atomic consistency is necessary. The current services still use Django and DRF primitives.
* Resolve authorization before listing, counting or retrieving records. Check department, role and individual relationships again for mutations inside the transaction. Never infer profile IDs from user IDs.

## Delivery and resilience

Write durable intents alongside domain changes. The first outbox contains verification and recovery intents. A periodic Celery job claims work with PostgreSQL row locks. Messages contain no credentials. Keep the audit trail distinct from pending work. Future cross-module events should carry event ID, type, version, subject ID and time. Require idempotent consumers and test redelivery before adding them.

The 256 MiB Redis cache uses allkeys-lfu. The separate 512 MiB broker uses noeviction and AOF. Cache eviction cannot clear login limits or approval state. PostgreSQL retains pending work during broker outages. Monitor backlog age, failed jobs, memory, service latency and authorization denials before deployment.

For seating, lock a stable scope row, check the expected revision, validate uniqueness, publish and append history in one transaction. Keep [the seating proposal](../foundation/seating-remediation.md) separate from implementation.

## Evolution

Measure queue delay, resource contention and deployment needs before extracting notifications, reports, scheduling or analytics. Start compute-heavy jobs in separate worker queues. Extract only with documented ownership, contracts, failure handling and rollback. The tradeoff is one coordinated core release and shared database migrations.

[Identity implementation and limitations](../foundation/identity.md)
